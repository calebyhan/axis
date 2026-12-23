import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      // Every color points at a token in globals.css. They are plain CSS variables, so
      // Tailwind opacity modifiers (`bg-surface/50`) do not work on them: add a token instead.
      colors: {
        background: "var(--background)",
        surface: "var(--surface)",
        raised: "var(--raised)",
        fill: "var(--fill)",
        "fill-strong": "var(--fill-strong)",
        border: "var(--line)",
        line: "var(--line)",
        "line-strong": "var(--line-strong)",
        soft: "var(--text-soft)",
        muted: "var(--text-muted)",
        faint: "var(--text-faint)",
        good: "var(--good)",
        "good-fill": "var(--good-fill)",
        warn: "var(--warn)",
        "warn-fill": "var(--warn-fill)",
        bad: "var(--bad)",
        "bad-fill": "var(--bad-fill)",
        "accent-fill": "var(--accent-fill)",
      },
      // Preflight falls back to a near-white border when a color class is missing.
      borderColor: {
        DEFAULT: "var(--line)",
      },
      fontFamily: {
        sans: ["var(--font-text)"],
        figure: ["var(--font-figure)", "var(--font-text)"],
      },
    },
  },
  plugins: [],
};

export default config;
