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
        "heat-0": "var(--heatmap-0)",
        "heat-1": "var(--heatmap-1)",
        "heat-2": "var(--heatmap-2)",
        "heat-3": "var(--heatmap-3)",
        "heat-4": "var(--heatmap-4)",
        "heat-border": "var(--heatmap-border)",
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
