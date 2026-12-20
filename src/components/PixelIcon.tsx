const icons = {
  clip: "M3 2h2V0h6v2h3v14H2V2ZM4 4v10h8V4h-1v1H5V4ZM7 2v1h2V2ZM6 7h4v1H6ZM6 10h3v1H6Z",
  copy: "M1 0h10v4H9V2H3v8h1v2H1ZM5 5h10v11H5ZM7 7v7h6V7Z",
  file: "M2 0h8v2h2v2h2v12H2ZM4 2v12h8V6H8V2ZM6 8h4v1H6ZM6 11h4v1H6Z",
  invoice: "M0 4h6V2h4v2h6v10H0ZM2 6v6h12V6ZM2 8h4v1H2ZM10 8h4v1h-4ZM7 8h2v2H7Z",
  search: "M3 0h6v1h2v2h1v6h-1v1h1v1h2v2h2v3h-3v-2h-2v-2h-1v-1H9v1H3v-1H1V9H0V3h1V1h2ZM4 2v1H3v1H2v4h1v1h1v1h4V9h1V8h1V4H9V3H8V2Z",
  heart: "M1 4h2V2h4v2h2V2h4v2h2v5h-2v2h-2v2H9v2H7v-2H5v-2H3V9H1Z",
  enter: "M12 2h2v8H6v2h2v2H5v-2H3v-2H1V8h2V6h2V4h3v2H6v2h6Z",
  add: "M7 1h2v6h6v2H9v6H7V9H1V7h6Z",
} as const;

export function PixelIcon({ name, size = 15 }: { name: keyof typeof icons; size?: number }) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 16 16" shapeRendering="crispEdges">
      <path fill="currentColor" fillRule="evenodd" d={icons[name]} />
    </svg>
  );
}
