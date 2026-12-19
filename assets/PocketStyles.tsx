import { useId } from "react";

// Each picker, preview and desktop instance needs its own SVG paint servers.
export function BoboPocket() {
  const id = useId().replace(/:/g, "");
  return (
    <svg className="companion-sprite" viewBox="0 0 240 220" aria-hidden="true">
      <defs>
        <radialGradient id={id + "-grape"} cx=".32" cy=".18" r=".86">
          <stop stopColor="#efccff"/>
          <stop offset=".27" stopColor="#ce9bff"/>
          <stop offset=".68" stopColor="#a272fc"/>
          <stop offset=".88" stopColor="#8952e9"/>
          <stop offset="1" stopColor="#6c35be"/>
        </radialGradient>
        <radialGradient id={id + "-lemon"} cx=".35" cy=".19" r=".85">
          <stop stopColor="#fffcd3"/>
          <stop offset=".36" stopColor="#ffea79"/>
          <stop offset=".77" stopColor="#ffbf32"/>
          <stop offset="1" stopColor="#f18a0d"/>
        </radialGradient>
        <linearGradient id={id + "-rim"} x2="0" y2="1">
          <stop stopColor="#fff6fc"/>
          <stop offset=".2" stopColor="#ffdcf3"/>
          <stop offset=".64" stopColor="#ebadff"/>
          <stop offset="1" stopColor="#bf7bee"/>
        </linearGradient>
        <linearGradient id={id + "-flame"} x1=".14" y1="0" x2=".6" y2="1">
          <stop stopColor="#ffffff" stopOpacity=".9"/>
          <stop offset="1" stopColor="#fee2ff" stopOpacity=".02"/>
        </linearGradient>
        <radialGradient id={id + "-blush"}>
          <stop stopColor="#ff66a8" stopOpacity=".88"/>
          <stop offset="1" stopColor="#ff73ad" stopOpacity="0"/>
        </radialGradient>
        <radialGradient id={id + "-toe"} cx=".37" cy=".26" r=".74">
          <stop stopColor="#d199ff"/>
          <stop offset=".57" stopColor="#ad74fa"/>
          <stop offset="1" stopColor="#7033bc"/>
        </radialGradient>
      </defs>
      <g className="pocket-body">
        <g className="pocket-feet" fill={"url(#" + id + "-toe)"}>
          <ellipse cx="76" cy="182" rx="24" ry="15" transform="rotate(-18 76 182)"/>
          <ellipse cx="165" cy="182" rx="24" ry="15" transform="rotate(18 165 182)"/>
        </g>
        <g className="pocket-rear">
          <path d="M42 114C40 45 75 49 120 49S200 43 198 114" fill="#572f8a" stroke="#8247d5" strokeWidth="6"/>
          <path d="M48 91Q51 53 87 53H154Q191 53 192 91" fill="none" stroke={"url(#" + id + "-rim)"} strokeWidth="12" strokeLinecap="round"/>
          <circle cx="139" cy="42" r="18" fill={"url(#" + id + "-lemon)"}/>
          <ellipse cx="133" cy="34" rx="5" ry="3.3" transform="rotate(-30 133 34)" fill="white" opacity=".87"/>
        </g>
        <g className="pocket-papers" opacity="0">
          <g transform="rotate(-13 106 58)">
            <rect x="66" y="8" width="78" height="87" rx="8" fill="#ffd175" stroke="#e79937" strokeWidth="2"/>
            <path d="M80 24H108M80 36H125M80 48H120" stroke="#ad641e" strokeWidth="5" strokeLinecap="round"/>
          </g>
          <g transform="rotate(12 148 60)">
            <rect x="122" y="17" width="56" height="69" rx="7" fill="#fffcf3" stroke="#d8a372" strokeWidth="2"/>
            <circle cx="159" cy="30" r="5" fill="#ff9f55"/>
            <path d="M128 50L142 34L154 46L162 39L172 52V64H128Z" fill="#3dc4b0"/>
          </g>
        </g>
        <g className="pocket-front">
          <path d="M120 55C161 55 181 54 198 86C219 122 229 169 183 181C149 191 94 190 57 182C10 172 21 122 42 86C58 56 79 55 120 55Z" fill={"url(#" + id + "-grape)"}/>
          <path d="M32 139C29 175 69 179 117 179Q192 182 205 153" stroke="#ffadfc" strokeWidth="4" strokeLinecap="round" fill="none" opacity=".32"/>
          <path d="M43 100C55 60 81 62 123 63Q164 64 177 80Q139 75 102 92Q60 108 43 100Z" fill={"url(#" + id + "-flame)"} opacity=".5"/>
          <path d="M46 91Q54 55 88 55H154Q187 55 194 89" fill="none" stroke="#56209d" strokeOpacity=".38" strokeWidth="13" strokeLinecap="round" transform="translate(0 5)"/>
          <path d="M46 91Q54 55 88 55H154Q187 55 194 89" fill="none" stroke={"url(#" + id + "-rim)"} strokeWidth="12" strokeLinecap="round"/>
          <path d="M46 87Q55 52 88 52H150Q184 51 193 85" stroke="#ffffff" strokeLinecap="round" strokeWidth="2.4" fill="none"/>
          <g className="pocket-knob">
            <ellipse cx="104" cy="62" rx="16" ry="5" fill="#744291" opacity=".25"/>
            <circle cx="102" cy="42" r="18.4" fill={"url(#" + id + "-lemon)"}/>
            <ellipse cx="96" cy="34" rx="5.3" ry="3.4" transform="rotate(-32 96 34)" fill="white" opacity=".87"/>
          </g>
          <path d="M48 111L53 103" stroke="#fff5e9" strokeWidth="8" strokeLinecap="round" opacity=".86"/>
          <circle cx="44" cy="122" r="3" fill="#fff3dc" opacity=".85"/>
          <path d="M190 167Q207 159 206 142" fill="none" stroke="#ffcef8" strokeWidth="4" opacity=".64" strokeLinecap="round"/>
          <g>
            <g fill={"url(#" + id + "-blush)"}>
              <ellipse cx="75" cy="141" rx="25" ry="13"/>
              <ellipse cx="164" cy="141" rx="25" ry="13"/>
            </g>
            <g className="pocket-eyes" fill="#2d184f">
              <ellipse cx="88" cy="122" rx="8.5" ry="10.5"/>
              <ellipse cx="152" cy="122" rx="8.5" ry="10.5"/>
              <g fill="#fff">
                <circle cx="85.5" cy="118" r="2.7"/>
                <circle cx="149.5" cy="118" r="2.7"/>
              </g>
            </g>
            <g stroke="#351459" strokeLinecap="round" strokeWidth="5.6" fill="none">
              <path className="pocket-smile" d="M109 131Q120 148 131 131"/>
              <path className="pocket-joy" opacity="0" d="M78 124Q88 110 98 124M142 124Q152 110 162 124"/>
            </g>
            <ellipse className="pocket-oh" opacity="0" cx="120" cy="136" rx="6.6" ry="8" fill="#351459"/>
            <path d="M67 139l-2 4M75 139l-2 4M166 139l-2 4M174 139l-2 4" stroke="#ffdcf5" strokeWidth="3.2" strokeLinecap="round"/>
          </g>
        </g>
      </g>
    </svg>
  );
}

export function PostPocket() {
  const id = useId().replace(/:/g, "");
  return (
    <svg className="companion-sprite" viewBox="0 0 240 220" aria-hidden="true">
      <defs>
        <g id={id + "-wing"} stroke="#172951" strokeWidth="5" strokeLinejoin="round" strokeLinecap="round">
          <path d="M70 125C49 124 22 117 23 105Q23 99 32 99Q7 86 11 75Q13 68 24 72Q8 53 17 47Q23 43 35 55Q58 78 73 80Z" fill="#fff9e7"/>
          <path d="M33 76L48 87M39 99L53 103" fill="none" strokeWidth="3.7"/>
        </g>
        <pattern id={id + "-dots"} width="6" height="6" patternUnits="userSpaceOnUse">
          <circle cx="2" cy="2" r="1.5" fill="#a85a14"/>
        </pattern>
      </defs>
      <g className="pocket-body" stroke="#172951" strokeWidth="5" strokeLinejoin="round" strokeLinecap="round">
        <g className="pocket-left">
          <use href={"#" + id + "-wing"}/>
        </g>
        <g className="pocket-right">
          <use href={"#" + id + "-wing"} transform="translate(240) scale(-1 1)"/>
        </g>
        <g transform="rotate(-8 123 117)">
          <g fill="#428ffa">
            <path d="M78 155C68 169 59 175 65 181Q77 191 99 160Z"/>
            <path d="M151 155Q160 189 174 180Q180 173 170 154Z"/>
          </g>
          <g className="pocket-rear">
            <rect x="95" y="40" width="48" height="35" rx="12" fill="#4b96ff"/>
            <path d="M106 56Q106 50 112 50H126Q132 50 132 56V65H106Z" fill="#fff8e8" strokeWidth="3.2"/>
            <rect x="51" y="56" width="140" height="98" rx="23" fill="#ad591e"/>
          </g>
          <g className="pocket-papers" opacity="0">
            <g transform="rotate(-7 104 49)">
              <rect x="77" y="18" width="87" height="59" rx="7" fill="#fff7d8" strokeWidth="4.7"/>
              <path d="M81 22L115 49Q121 54 126 49L160 22" fill="#fffaf1" strokeWidth="4"/>
              <path d="M121 54L114 47Q111 40 121 42Q131 39 128 47Z" fill="#ff524a" strokeWidth="2"/>
            </g>
          </g>
          <g className="pocket-front">
            <path d="M51 80Q51 68 65 68H175Q190 68 191 83L196 140Q197 166 173 166H69Q43 166 45 141Z" fill="#ff9b23"/>
            <path d="M162 151Q186 152 192 126V148Q190 163 171 163H82V153Z" stroke="none" fill={"url(#" + id + "-dots)"}/>
            <path d="M71 75H170Q185 75 185 93V133Q185 153 164 153H67Q48 153 49 133L53 92Q55 75 71 75Z" fill="#ffc039" stroke="none"/>
            <path d="M52 82Q54 65 70 65H174Q189 65 191 82L193 104Q192 115 180 115H54Q46 114 48 104Z" fill="#ffda54"/>
            <path d="M58 102Q56 86 63 80Q66 75 77 75H90" fill="none" stroke="#fff6bc" strokeWidth="4"/>
            <path d="M95 116V126Q95 134 103 134H128Q135 134 135 126V116Z" fill="#4d96ff" strokeWidth="4.2"/>
            <path d="M106 124H124" strokeWidth="3.2"/>
            <g>
              <g className="pocket-eyes" fill="#172951" stroke="none">
                <ellipse cx="92" cy="93" rx="5.3" ry="7"/>
                <ellipse cx="138" cy="93" rx="5.3" ry="7"/>
              </g>
              <g fill="none" strokeWidth="4.8">
                <path className="pocket-smile" d="M107 99Q115 110 123 99"/>
                <path className="pocket-joy" opacity="0" d="M85 95Q92 83 99 95M131 95Q138 83 145 95"/>
              </g>
              <circle className="pocket-oh" opacity="0" cx="115" cy="100" r="5" fill="#172951" stroke="none"/>
            </g>
            <path d="M59 142Q61 154 78 154H153" strokeWidth="2.6" strokeDasharray="5 7" stroke="#fff1bb" fill="none"/>
            <g transform="rotate(13 166 114)">
              <rect x="151" y="99" width="31" height="33" rx="3" strokeWidth="3.5" fill="#fff6dc"/>
              <path d="M166 104L170 112L178 113L172 119L173 126L166 122L159 126L160 119L155 113L163 112Z" fill="#4b9bff" strokeWidth="2.4"/>
            </g>
          </g>
        </g>
      </g>
    </svg>
  );
}
