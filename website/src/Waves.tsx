// A static optical backdrop. Only the demo surface needs a live backdrop filter.
export function Waves() {
  return (
    <svg className="waves" aria-hidden="true" viewBox="0 0 1600 680" preserveAspectRatio="none">
      <defs>
        <linearGradient id="ice" x1=".12" y1=".95" x2=".39" y2=".15">
          <stop stopColor="#f5f8ff" />
          <stop offset=".34" stopColor="#b0d8ff" />
          <stop offset=".56" stopColor="#e3f9ff" />
          <stop offset=".73" stopColor="#8fcaff" />
          <stop offset=".91" stopColor="#4a95f9" />
          <stop offset=".986" stopColor="#dbf8ff" />
          <stop offset="1" stopColor="white" />
        </linearGradient>
        <linearGradient id="violet" x1=".83" y1=".03" x2=".95" y2=".93">
          <stop stopColor="#d2dfff" />
          <stop offset=".04" stopColor="#fcfeff" />
          <stop offset=".28" stopColor="#c2b7ff" />
          <stop offset=".51" stopColor="#839dfa" />
          <stop offset=".8" stopColor="#e8defd" />
          <stop offset="1" stopColor="#fff" />
        </linearGradient>
        <linearGradient id="lens" x1=".15" y1=".3" x2=".88" y2=".67">
          <stop stopColor="#2178ed" />
          <stop offset=".15" stopColor="#7cbaff" />
          <stop offset=".33" stopColor="#e4f3ff" />
          <stop offset=".54" stopColor="#91adff" />
          <stop offset=".8" stopColor="#a0b5ff" />
          <stop offset="1" stopColor="#7368f9" />
        </linearGradient>
        <linearGradient id="pearl" x1=".15" y1=".85" x2=".87" y2=".24">
          <stop stopColor="#f8faff" stopOpacity="0" />
          <stop offset=".32" stopColor="#effbff" stopOpacity=".78" />
          <stop offset=".67" stopColor="#fff" stopOpacity=".36" />
          <stop offset=".85" stopColor="#fff" stopOpacity=".9" />
          <stop offset=".98" stopColor="#ffdbf7" stopOpacity=".62" />
          <stop offset="1" stopColor="#afb1ff" stopOpacity=".4" />
        </linearGradient>
        <linearGradient id="fade" x2="0" y2="1">
          <stop stopColor="#f8faff" stopOpacity="0" />
          <stop offset=".42" stopColor="#f8faff" stopOpacity=".19" />
          <stop offset=".93" stopColor="#f8faff" />
        </linearGradient>
        <radialGradient id="glow">
          <stop stopColor="#fff" />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </radialGradient>
      </defs>
      <path fill="url(#violet)" d="M580 640C1090 562 1295 135 1620 32V700H580Z" />
      <path fill="url(#ice)" d="M-20 82C246 147 320 566 1064 486L1100 700H-20Z" />
      <path fill="url(#lens)" d="M-20 165C260 163 479 529 970 431S1352 131 1620 211V700H-20Z" />
      <path fill="url(#pearl)" d="M-20 10C240 94 235 548 792 571C260 662 278 270-20 242Z" />
      <path
        fill="url(#ice)"
        opacity=".81"
        d="M-20 360C310 477 444 309 792 571S1324 573 1620 503V700H-20Z"
      />
      <path fill="url(#pearl)" d="M624 545C1093 492 1147 100 1620 188V555C1140 68 1223 600 624 545Z" />
      <path fill="url(#pearl)" d="M1620 110C1327 251 1459 629 879 595C1223 575 1373 530 1620 353Z" />
      <g fill="none" stroke="white" strokeWidth="2" opacity=".85">
        <path d="M-20 10C240 94 235 548 792 571" />
        <path d="M-20 360C310 477 444 309 792 571" />
        <path d="M624 545C1093 492 1147 100 1620 188" />
        <path d="M1620 110C1327 251 1459 629 879 595" />
      </g>
      <ellipse fill="url(#glow)" cx="245" cy="272" rx="195" ry="34" transform="rotate(48 245 272)" />
      <ellipse fill="url(#glow)" cx="1410" cy="192" rx="180" ry="18" transform="rotate(-12 1410 192)" />
      <path fill="url(#fade)" d="M0 405H1600V685H0Z" />
    </svg>
  );
}
