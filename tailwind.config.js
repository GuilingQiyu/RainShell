/** @type {import('tailwindcss').Config} */
export default {
  darkMode: "class",
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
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
