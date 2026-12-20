// Vite (and so Vitest) imports any file's text with `?raw`.
declare module '*?raw' {
  const text: string;
  export default text;
}
