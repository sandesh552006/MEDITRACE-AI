from __future__ import annotations

from datetime import datetime, timezone
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from ..database import get_db
from ..models import Conversation, Message, Patient
from ..schemas import ChatQueryRequest, ChatResponseOut, ConversationOut, MessageOut, SourceCitation
from ..services.audit_service import log_audit_event
from ..services.rag_service import answer_patient_question

router = APIRouter(prefix="/api/chat", tags=["AI Clinical Assistant"])


@router.get("/conversations", response_model=list[ConversationOut])
def list_conversations(patient_id: str = Query(...), db: Session = Depends(get_db)):
    convs = (
        db.query(Conversation)
        .filter(Conversation.patient_id == patient_id)
        .order_by(Conversation.updated_at.desc())
        .all()
    )
    out = []
    for c in convs:
        cnt = db.query(Message).filter(Message.conversation_id == c.id).count()
        out.append(ConversationOut(
            id=c.id,
            patient_id=c.patient_id,
            title=c.title,
            created_at=c.created_at,
            updated_at=c.updated_at,
            message_count=cnt,
        ))
    return out


@router.get("/conversations/{conversation_id}/messages", response_model=list[MessageOut])
def get_messages(conversation_id: str, db: Session = Depends(get_db)):
    conv = db.query(Conversation).filter(Conversation.id == conversation_id).first()
    if not conv:
        raise HTTPException(status_code=404, detail="Conversation not found.")
    return (
        db.query(Message)
        .filter(Message.conversation_id == conversation_id)
        .order_by(Message.created_at.asc())
        .all()
    )


@router.delete("/conversations/{conversation_id}")
def delete_conversation(conversation_id: str, db: Session = Depends(get_db)):
    conv = db.query(Conversation).filter(Conversation.id == conversation_id).first()
    if not conv:
        raise HTTPException(status_code=404, detail="Conversation not found.")
    db.delete(conv)
    db.commit()
    return {"deleted": True, "id": conversation_id}


@router.post("/query", response_model=ChatResponseOut)
def ask_assistant(payload: ChatQueryRequest, db: Session = Depends(get_db)):
    patient = db.query(Patient).filter(Patient.id == payload.patient_id).first()
    if not patient:
        raise HTTPException(status_code=404, detail="Patient not found.")

    conv: Conversation | None = None
    if payload.conversation_id:
        conv = (
            db.query(Conversation)
            .filter(Conversation.id == payload.conversation_id, Conversation.patient_id == patient.id)
            .first()
        )
    if not conv:
        conv = Conversation(
            patient_id=patient.id,
            title=payload.question[:60].strip() + ("…" if len(payload.question) > 60 else ""),
        )
        db.add(conv)
        db.commit()
        db.refresh(conv)

    user_msg = Message(
        conversation_id=conv.id,
        patient_id=patient.id,
        role="user",
        content=payload.question,
        sources_json=[],
    )
    db.add(user_msg)
    db.commit()
    db.refresh(user_msg)

    rag_result = answer_patient_question(
        db,
        patient,
        payload.question,
        language=payload.language,
    )

    assistant_msg = Message(
        conversation_id=conv.id,
        patient_id=patient.id,
        role="assistant",
        content=rag_result["answer"],
        sources_json=rag_result["sources"],
        generation_mode=rag_result["generation_mode"],
        grounded_score=rag_result["grounded_score"],
        latency_ms=rag_result["latency_ms"],
    )
    db.add(assistant_msg)
    conv.updated_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(assistant_msg)

    log_audit_event(
        db,
        "AI_QUERY_SUBMITTED",
        patient_id=patient.id,
        resource_type="conversation",
        resource_id=conv.id,
        metadata={
            "question_length": len(payload.question),
            "generation_mode": rag_result["generation_mode"],
            "source_count": len(rag_result["sources"]),
            "grounded_score": rag_result["grounded_score"],
            "latency_ms": rag_result["latency_ms"],
        },
    )

    return ChatResponseOut(
        conversation_id=conv.id,
        user_message=user_msg,
        assistant_message=assistant_msg,
        sources=[SourceCitation(**s) for s in rag_result["sources"]],
        warning=rag_result["warning"],
    )
