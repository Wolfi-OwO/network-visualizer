/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      // Past this width a centred column leaves most of a 4K or ultrawide screen empty.
      screens: { '3xl': '1800px' },
      colors: {
        surface: {
          950: '#0f1110',
          900: '#151816',
          800: '#1c201d',
          700: '#272c28',
          600: '#3a413b',
        },
        accent: '#e6a23c',
      },
      // Squarer corners than Tailwind's defaults: the panels read as rack hardware, not as soft cards.
      borderRadius: { sm: '2px', DEFAULT: '3px', md: '4px', lg: '6px', xl: '8px' },
      fontFamily: {
        mono: ['JetBrains Mono', 'Fira Code', 'Consolas', 'monospace'],
      },
    },
  },
  plugins: [
    // Tailwind 3 has no pointer variant; touch targets grow only where the pointer is a finger.
    ({ addVariant }) => {
      addVariant('pointer-coarse', '@media (pointer: coarse)')
      // Phones get the sign-in form alone. Anything short gets a tighter one, so it fits one screen.
      addVariant('phone', '@media (max-width: 599px)')
      addVariant('tight', '@media (max-width: 599px) and (max-height: 760px), (max-height: 560px)')
      // A phone on its side has no height to stack in: the form goes side by side.
      // 4K and 8K screens: a short page would otherwise be a small block in an empty field.
      addVariant('uhd', '@media (min-width: 3000px) and (min-height: 1600px)')
      addVariant('flat', '@media (min-width: 600px) and (max-height: 440px)')
      // Room for two columns: a laptop, or a phone held sideways. A variant, not a screen: a raw screen
      // silently switches off every max-* variant in the app.
      addVariant('wide', '@media (min-width: 1024px), (min-width: 760px) and (max-height: 560px)')
    },
  ],
}
