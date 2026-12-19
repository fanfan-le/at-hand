/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  darkMode: "class",
  theme: {
    extend: {
      colors: {
        slate: { 50: "#fcfaf8", 200: "#ece7e3", 300: "#d9d1cb", 500: "#716761",
          600: "var(--muted)", 700: "#4e4641", 800: "#3f3732", 950: "#302925" },
        accent: "var(--accent)",
        wash: "var(--wash)",
        edge: "var(--edge)",
      },
      fontFamily: {
        sans: [
          "-apple-system",
          "BlinkMacSystemFont",
          "PingFang SC",
          "Microsoft YaHei",
          "Segoe UI",
          "Roboto",
          "sans-serif",
        ],
        mono: [
          "JetBrains Mono",
          "SF Mono",
          "Menlo",
          "Consolas",
          "monospace",
        ],
      },
    },
  },
  plugins: [],
};
