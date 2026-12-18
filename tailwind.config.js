/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./*.{js,ts,jsx,tsx}",
    "./components/**/*.{js,ts,jsx,tsx}",
    "./hooks/**/*.{js,ts,jsx,tsx}",
    "./services/**/*.{js,ts,jsx,tsx}",
  ],
  darkMode: "class",
  theme: {
    extend: {
      colors: {
        slate: {
          50: "#f8fafd",
          100: "#f0f4f9",
          200: "#e2e8f2",
          300: "#cbd5e3",
          400: "#91a1b8",
          500: "#61738c",
          600: "#45556e",
          700: "#2c3b52",
          800: "#152033", // Rich deep midnight navy
          850: "#0f1829", // Midnight sapphire
          900: "#0a101f", // Ultra-vibrant midnight navy background in dark mode
          950: "#050912",
        },
        indigo: {
          50: "#f5f3ff",
          100: "#ede9fe",
          200: "#ddd6fe",
          300: "#c084fc",
          400: "#a855f7",
          500: "#6366f1", // Vibrant brand primary
          600: "#4f46e5", // Vibrant interactive primary
          700: "#4338ca",
          800: "#3730a3",
          900: "#312e81",
        },
        blue: {
          50: "#f0f7ff",
          100: "#e0f2fe",
          200: "#bae6fd",
          300: "#7dd3fc",
          400: "#38bdf8", // Luminous sky blue
          500: "#2563eb", // Vibrant sapphire blue
          600: "#1d4ed8", // Rich deep blue
          700: "#1e40af",
          800: "#1e3a8a",
          900: "#172554",
        },
        emerald: {
          50: "#ecfdf5",
          100: "#d1fae5",
          200: "#a7f3d0",
          300: "#6ee7b7",
          400: "#34d399",
          500: "#00c875", // Glowing emerald green
          600: "#00a859", // Rich leaf green
          700: "#047857",
          800: "#065f46",
          900: "#064e3b",
        },
        green: {
          50: "#f0fdf4",
          100: "#dcfce7",
          200: "#bbf7d0",
          300: "#86efac",
          400: "#4ade80",
          500: "#10b981", // Vibrant standard green
          600: "#059669", // Vibrant darker green
          700: "#15803d",
          800: "#166534",
          900: "#14532d",
        },
        amber: {
          50: "#fff9eb",
          100: "#fef0c7",
          200: "#fde087",
          300: "#fcc838",
          400: "#ffb703", // Radiant solar gold
          500: "#ff9e00", // Vibrant warm amber-gold
          600: "#f07800", // Saturated rich amber
          700: "#c75c00",
          800: "#9e4700",
          900: "#78350f",
        },
        red: {
          50: "#fef2f2",
          100: "#fee2e2",
          200: "#fecaca",
          300: "#fca5a5",
          400: "#f87171",
          500: "#ff2d55", // Intense crimson-red
          600: "#e00034", // Vivid ruby-red
          700: "#b91c1c",
          800: "#991b1b",
          900: "#7f1d1d",
        },
      },
      keyframes: {
        fadeIn: {
          "0%": { opacity: "0", transform: "scale(0.95)" },
          "100%": { opacity: "1", transform: "scale(1)" },
        },
        slideDown: {
          "0%": { transform: "translateY(-100%)" },
          "100%": { transform: "translateY(0)" },
        },
        slideUp: {
          "0%": { transform: "translateY(100%)", opacity: "0" },
          "100%": { transform: "translateY(0)", opacity: "1" },
        },
        slideLeft: {
          "0%": { transform: "translateX(100%)" },
          "100%": { transform: "translateX(0)" },
        },
        slideOutRight: {
          "0%": { transform: "translateX(0)", opacity: "1" },
          "100%": { transform: "translateX(100%)", opacity: "0" },
        },
        shake: {
          "0%, 100%": { transform: "translateX(0)" },
          "10%, 30%, 50%, 70%, 90%": { transform: "translateX(-4px)" },
          "20%, 40%, 60%, 80%": { transform: "translateX(4px)" },
        },
        "slide-down-infinite": {
          "0%": { top: "0%" },
          "50%": { top: "100%" },
          "100%": { top: "0%" },
        },
        pulseSoft: {
          "0%, 100%": { opacity: "1", transform: "scale(1)" },
          "50%": { opacity: "0.8", transform: "scale(0.98)" },
        },
      },
      animation: {
        "fade-in": "fadeIn 0.3s ease-out",
        "slide-down": "slideDown 0.3s ease-out",
        "slide-up": "slideUp 0.3s ease-out",
        "slide-left": "slideLeft 0.3s ease-out",
        "slide-out-right": "slideOutRight 0.5s ease-in forwards",
        shake: "shake 0.5s cubic-bezier(.36,.07,.19,.97) both",
        "slide-down-infinite": "slide-down-infinite 3s linear infinite",
        "pulse-soft": "pulseSoft 2s ease-in-out infinite",
      },
    },
  },
  plugins: [],
};
