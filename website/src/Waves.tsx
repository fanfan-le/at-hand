// Static layers keep the landscape off the animation loop.
export function Waves() {
  return (
    <svg
      aria-hidden="true"
      className="waves"
      viewBox="0 0 1600 660"
      preserveAspectRatio="xMidYMax slice"
    >
      <defs>
        <linearGradient id="far" x2=".22" y2="1">
          <stop stopColor="#dcecf9" />
          <stop offset="1" stopColor="#8fbde9" />
        </linearGradient>
        <linearGradient id="mid" x2="0" y2="1">
          <stop stopColor="#a9d2f6" />
          <stop offset="1" stopColor="#5a96de" />
        </linearGradient>
        <linearGradient id="close" x2="0.2" y2="1">
          <stop stopColor="#5ba3ea" />
          <stop offset="1" stopColor="#2359b7" />
        </linearGradient>
        <linearGradient id="front" x2=".3" y2="1">
          <stop stopColor="#3669bb" />
          <stop offset="1" stopColor="#1b3684" />
        </linearGradient>
        <linearGradient id="sun" x2="0" y2="1">
          <stop stopColor="#ffce73" />
          <stop offset="1" stopColor="#fff6de" />
        </linearGradient>
        <radialGradient id="dawn">
          <stop stopColor="#fff0bd" />
          <stop offset="1" stopColor="#fff5d8" stopOpacity="0" />
        </radialGradient>
        <g id="swift" stroke="#36547c" strokeWidth="2.4" strokeLinecap="round" fill="none">
          <path d="M0 0Q10 1 15 9Q20 -1 31 -3" />
        </g>
      </defs>
      <circle cx="1270" cy="232" r="287" fill="url(#dawn)" />
      <circle cx="1270" cy="232" r="89" fill="url(#sun)" />
      <use href="#swift" transform="translate(260 165) rotate(8) scale(.85)" />
      <use href="#swift" transform="translate(310 126) rotate(-12) scale(1.2)" />
      <use href="#swift" transform="translate(375 142) rotate(12) scale(.62)" />
      <g stroke="#ffffffb5" strokeWidth="2">
        <path
          fill="url(#far)"
          d="M-20 225Q65 202 228 266T534 302Q923 241 1102 315Q1264 270 1380 209T1640 160V710H-20Z"
        />
        <path
          fill="url(#mid)"
          d="M-20 250Q94 263 248 344T668 412Q1220 451 1392 288Q1490 214 1640 208V710H-20Z"
        />
        <path fill="url(#close)" d="M-20 331C210 342 170 423 560 488S1165 314 1660 307V710H-20Z" />
        <path fill="url(#front)" d="M-20 408C361 576 411 409 767 515S1322 467 1630 372V710H-20Z" />
        <path
          fill="url(#close)"
          d="M-20 430C184 455 200 601 612 610S1065 520 1320 519Q1474 524 1620 581V710H-20Z"
        />
        <path fill="url(#front)" d="M-20 514C290 482 424 670 817 645Q1282 612 1620 442V710H-20Z" />
      </g>
    </svg>
  );
}
