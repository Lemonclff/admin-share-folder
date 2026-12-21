import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./app/**/*.{js,ts,jsx,tsx,mdx}",
    "./components/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  darkMode: "class",
  theme: {
    extend: {
      colors: {
        lumina: {
          yellow: "#ffe17c",
          charcoal: "#171e19",
          sage: "#b7c6c2",
          ink: "#000000",
          panel: "#272727",
          muted: "#f4f4f5",
          star: "#ffbc2e",
        },
        nexus: {
          50: "#fffbe6",
          100: "#fff3bf",
          200: "#ffe17c",
          300: "#ffd447",
          400: "#ffbc2e",
          500: "#171e19",
          600: "#000000",
          700: "#000000",
          800: "#171e19",
          900: "#171e19",
          950: "#000000",
        },
        surface: {
          DEFAULT: "var(--color-surface)",
          secondary: "var(--color-surface-secondary)",
          elevated: "var(--color-surface-elevated)",
        },
        border: {
          DEFAULT: "var(--color-border)",
        },
      },
      fontFamily: {
        display: [
          "'Cabinet Grotesk'",
          "'Noto Sans TC'",
          "system-ui",
          "sans-serif",
        ],
        sans: ["'Satoshi'", "'Noto Sans TC'", "system-ui", "sans-serif"],
        mono: ["'JetBrains Mono'", "ui-monospace", "SFMono-Regular", "monospace"],
      },
      boxShadow: {
        "neo-sm": "2px 2px 0px 0px #000000",
        neo: "4px 4px 0px 0px #000000",
        "neo-lg": "8px 8px 0px 0px #000000",
        "neo-xl": "12px 12px 0px 0px #000000",
        glow: "4px 4px 0px 0px #000000",
        "glow-sm": "3px 3px 0px 0px #000000",
        card: "var(--shadow-card)",
      },
      transitionTimingFunction: {
        spring: "cubic-bezier(0.175, 0.885, 0.32, 1.275)",
        "out-expo": "cubic-bezier(0.16, 1, 0.3, 1)",
      },
      animation: {
        "slide-in": "slideIn 0.25s cubic-bezier(0.16, 1, 0.3, 1)",
        "fade-in": "fadeIn 0.2s ease-out",
        "fade-up": "fade-up 0.35s cubic-bezier(0.16, 1, 0.3, 1)",
        "page-enter": "page-enter 0.28s cubic-bezier(0.16, 1, 0.3, 1)",
        "scale-in": "scale-in 0.22s cubic-bezier(0.16, 1, 0.3, 1)",
        "sheet-up": "sheet-up 0.3s cubic-bezier(0.16, 1, 0.3, 1)",
        marquee: "marquee 28s linear infinite",
      },
      keyframes: {
        slideIn: {
          "0%": { opacity: "0", transform: "translateY(8px)" },
          "100%": { opacity: "1", transform: "translateY(0)" },
        },
        fadeIn: {
          "0%": { opacity: "0" },
          "100%": { opacity: "1" },
        },
        "fade-up": {
          "0%": { opacity: "0", transform: "translateY(10px)" },
          "100%": { opacity: "1", transform: "translateY(0)" },
        },
        "page-enter": {
          "0%": { opacity: "0", transform: "translateY(6px)" },
          "100%": { opacity: "1", transform: "translateY(0)" },
        },
        "scale-in": {
          "0%": { opacity: "0", transform: "scale(0.96)" },
          "100%": { opacity: "1", transform: "scale(1)" },
        },
        "sheet-up": {
          "0%": { opacity: "0", transform: "translateY(100%)" },
          "100%": { opacity: "1", transform: "translateY(0)" },
        },
        "slide-from-left": {
          "0%": { opacity: "0", transform: "translateX(-100%)" },
          "100%": { opacity: "1", transform: "translateX(0)" },
        },
        marquee: {
          "0%": { transform: "translateX(0%)" },
          "100%": { transform: "translateX(-50%)" },
        },
      },
    },
  },
  plugins: [],
};

export default config;
