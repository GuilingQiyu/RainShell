/** @type {import('tailwindcss').Config} */
const scale = (prefix) => ({
  50: `rgb(var(--rs-${prefix}-50) / <alpha-value>)`,
  100: `rgb(var(--rs-${prefix}-100) / <alpha-value>)`,
  200: `rgb(var(--rs-${prefix}-200) / <alpha-value>)`,
  300: `rgb(var(--rs-${prefix}-300) / <alpha-value>)`,
  400: `rgb(var(--rs-${prefix}-400) / <alpha-value>)`,
  500: `rgb(var(--rs-${prefix}-500) / <alpha-value>)`,
  600: `rgb(var(--rs-${prefix}-600) / <alpha-value>)`,
  700: `rgb(var(--rs-${prefix}-700) / <alpha-value>)`,
  800: `rgb(var(--rs-${prefix}-800) / <alpha-value>)`,
  900: `rgb(var(--rs-${prefix}-900) / <alpha-value>)`,
  950: `rgb(var(--rs-${prefix}-950) / <alpha-value>)`,
});

export default {
  darkMode: "class",
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        slate: scale("slate"),
        sky: scale("sky"),
      },
      fontFamily: {
        mono: [
          "'JetBrains Mono'",
          "'Cascadia Mono'",
          "'SF Mono'",
          "'Menlo'",
          "'Consolas'",
          "'Noto Sans Mono'",
          "ui-monospace",
          "SFMono-Regular",
          "monospace",
        ],
      },
    },
  },
  plugins: [],
};
