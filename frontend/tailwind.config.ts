import type { Config } from "tailwindcss";

const config: Config = {
  darkMode: ["class"],
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        brand: {
          teal: "#0F766E",
          "teal-hover": "#0D645D",
          "teal-light": "#CCFBF1",
          emerald: "#10B981",
          navy: "#102A43",
          "navy-light": "#1B3A57",
        },
        surface: {
          bg: "var(--bg-canvas)",
          card: "var(--bg-card)",
          muted: "var(--bg-muted)",
          border: "var(--border-color)",
        },
        ink: {
          primary: "var(--text-primary)",
          secondary: "var(--text-secondary)",
        },
        status: {
          warning: "#F59E0B",
          error: "#EF4444",
          success: "#10B981",
        },
      },
      fontFamily: {
        sans: ["var(--font-inter)", "system-ui", "sans-serif"],
        heading: ["var(--font-plus-jakarta)", "var(--font-inter)", "system-ui", "sans-serif"],
      },
      borderRadius: {
        card: "14px",
        control: "10px",
      },
      boxShadow: {
        soft: "0 1px 3px 0 rgba(16, 42, 67, 0.04), 0 1px 2px -1px rgba(16, 42, 67, 0.04)",
        card: "0 4px 16px -4px rgba(16, 42, 67, 0.06), 0 1px 3px 0 rgba(16, 42, 67, 0.04)",
      },
    },
  },
  plugins: [],
};

export default config;
