declare module '*.module.css' {
  const classes: Readonly<Record<string, string>>;
  export default classes;
}

declare module '*.css';

declare module '*?inline' {
  const dataUrl: string;
  export default dataUrl;
}

declare module '*.webp?no-inline' {
  const url: string;
  export default url;
}

declare module '*.webp' {
  const url: string;
  export default url;
}
