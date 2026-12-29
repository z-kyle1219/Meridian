/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        forest: "var(--color-forest)",
        "forest-hover": "var(--color-forest-hover)",
        "forest-border": "var(--color-forest-border)",
        mint: "var(--color-mint)",
        "mint-soft": "var(--color-mint-soft)",
        "mint-ink": "var(--color-mint-ink)",
        lime: "var(--color-lime)",
        amber: "var(--color-amber)",
        "amber-soft": "var(--color-amber-soft)",
        rose: "var(--color-rose)",
        "rose-soft": "var(--color-rose-soft)",
        mist: "var(--surface-mist)",
        sage: "var(--surface-sage)",
        surface: "var(--surface-card)",
        ink: "var(--text-ink)",
        subink: "var(--text-subink)",
        hairline: "var(--border-hairline)",
      },
      fontFamily: {
        display: "var(--font-display)",
        body: "var(--font-body)",
        mono: "var(--font-mono)",
      },
    },
  },
  plugins: [],
};
