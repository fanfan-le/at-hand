import rhinos from "./shixi.png";
import whale from "./whale.svg";
import jelly from "./jelly.svg";
import ghost from "./ghost.svg";
import frog from "./frog.svg";
import mushroom from "./mushroom.svg";
import shiba from "./shiba.svg";
import panda from "./panda.svg";
import fox from "./fox.svg";
import dino from "./dino.svg";
import bot from "./bot.svg";
import duck from "./duck.svg";
import astro from "./astro.svg";
import otter from "./otter.svg";
import bunny from "./bunny.svg";
import cat from "./cat.svg";

// Stable keys preserve the user's choice across upgrades from the geometric controls.
export const stoneFriends = {
  peek: { name: "探头小犀", note: "好奇地看一眼" },
  nap: { name: "瞌睡小犀", note: "安静陪你加班" },
  dash: { name: "飞递小犀", note: "捎来一封信" },
  wish: { name: "星愿小犀", note: "送你一颗星" },
};

export const companions = {
  ball: { name: "小海獭", icon: otter, fur: "#ffc887", ink: "#693926" },
  pill: { name: "奶糖兔", icon: bunny, fur: "#fff6f4", ink: "#674357" },
  tab: { name: "星星猫", icon: cat, fur: "#535f82", ink: "#252e50" },
  panda: { name: "团子熊猫", icon: panda, fur: "#353345", ink: "#292935" },
  fox: { name: "枫叶狐", icon: fox, fur: "#ff9c4d", ink: "#783828" },
  dino: { name: "薄荷龙", icon: dino, fur: "#6ad7ab", ink: "#1f5349" },
  bot: { name: "蓝莓机甲", icon: bot, fur: "#a6d7ff", ink: "#26396c" },
  duck: { name: "柠檬鸭", icon: duck, fur: "#ffe066", ink: "#854827" },
  astro: { name: "小宇航员", icon: astro, fur: "#fcfaf8", ink: "#414263" },
  whale: { name: "海盐鲸", icon: whale, fur: "#8dddf8", ink: "#215173" },
  jelly: { name: "樱花水母", icon: jelly, fur: "#ffb6da", ink: "#713e76" },
  ghost: { name: "月光幽灵", icon: ghost, fur: "#efeaff", ink: "#514577" },
  frog: { name: "青柠蛙", icon: frog, fur: "#a0df77", ink: "#376642" },
  mushroom: { name: "莓果菇", icon: mushroom, fur: "#fff2ce", ink: "#713a38" },
  shiba: { name: "橘子柴", icon: shiba, fur: "#ffbc6c", ink: "#723e2f" },
};

export const dockShapes = { ...stoneFriends, ...companions };
type Shape = keyof typeof dockShapes;

// Each rhino is a separate full pose. Animate only the small accents, never the hit target.
function StoneFriend({
  shape,
}: {
  /** Position in the transparent sticker sheet. */ shape: keyof typeof stoneFriends;
}) {
  return (
    <span className="greeter stone-friend" data-pose={shape} aria-hidden="true">
      <span className="stone-crop">
        <img src={rhinos} alt="" draggable={false} />
      </span>
      <svg
        className="stone-fx"
        viewBox="0 0 100 96"
        fill="none"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {shape === "peek" && (
          <path stroke="#0a91bd" strokeWidth="4" d="M9 36L2 31M17 27L12 18M26 21L25 12" />
        )}
        {shape === "nap" && (
          <path stroke="#6157b9" strokeWidth="3.6" d="M6 29h9l-9 10h9M17 10h13L17 23h13" />
        )}
        {shape === "dash" && (
          <path
            stroke="#c5395e"
            fill="#ff8297"
            strokeWidth="2"
            d="M22 17C11 3 0 19 22 31C44 19 33 3 22 17Z"
          />
        )}
        {shape === "wish" && (
          <path
            fill="#ffe672"
            stroke="#de8929"
            strokeWidth="2"
            d="M18 9L21 19L30 22L21 26L18 35L14 26L5 22L14 19ZM41 5L43 11L49 13L43 15L41 21L39 15L33 13L39 11Z"
          />
        )}
      </svg>
    </span>
  );
}

// Match the accessory to the character's silhouette instead of reusing a waving paw.
function Greeting({ shape }: { /** Classic companion key. */ shape: keyof typeof companions }) {
  const pet = companions[shape];
  switch (shape) {
    case "whale":
    case "jelly":
      return (
        <g className="rise-fx" fill="#e1fbff" stroke="#438dba" strokeWidth="1.8">
          <circle cx="13" cy="65" r="7" />
          <circle cx="7" cy="49" r="3.5" />
          <circle cx="24" cy="78" r="4" />
        </g>
      );
    case "panda":
    case "pill":
      return (
        <g className="snack-fx" stroke={pet.ink} strokeWidth="2.4" strokeLinejoin="round">
          {shape === "panda" ? (
            <>
              <path fill="#86c87d" d="M11 84L36 51L41 55L17 88Z" />
              <path fill="#53a270" d="M27 66Q24 46 14 47Q11 58 27 66Q49 61 49 71Q32 77 27 66Z" />
            </>
          ) : (
            <>
              <path fill="#69c572" d="M16 66Q1 62 4 55L13 57Q8 46 15 45L20 56Q27 47 29 54L23 66Z" />
              <path fill="#ff9444" d="M11 65Q15 54 27 60Q32 65 34 86Q15 78 11 65Z" />
              <path d="M13 68L19 66M25 71L30 69" stroke="#bd5226" />
            </>
          )}
          <ellipse cx="30" cy="80" rx="10" ry="7" fill={pet.fur} />
        </g>
      );
    case "frog":
    case "mushroom":
    case "fox":
      return (
        <g className="sprout-fx" stroke="#245d4a" strokeWidth="2.3" strokeLinejoin="round">
          <path
            d="M28 78Q26 56 5 56Q5 74 28 78Q39 55 49 66Q46 78 28 78Z"
            fill={shape === "fox" ? "#ffb852" : "#95dc82"}
          />
          <path d="M18 68L33 87M28 78L39 70" />
          <ellipse cx="35" cy="82" rx="9" ry="6" fill={pet.fur} stroke={pet.ink} />
        </g>
      );
    case "ghost":
    case "astro":
    case "tab":
      return (
        <g className="spark-fx" stroke={pet.ink} strokeWidth="2.4" strokeLinejoin="round">
          <path fill="#ffdb67" d="M22 54L28 64L40 65L32 74L34 86L22 80L12 85L13 73L5 64L17 63Z" />
          <path d="M18 67L22 62" stroke="white" strokeWidth="3.5" strokeLinecap="round" />
        </g>
      );
    case "duck":
    case "bot":
      return (
        <g className="signal-fx" stroke={pet.ink} strokeWidth="2.5" strokeLinejoin="round">
          <path d="M6 65L42 58L19 83L17 71Z" fill="white" />
          <path d="M17 71L42 58L24 74L19 83Z" fill="#74c2ff" />
        </g>
      );
    default:
      return (
        <>
          <g className="hello-paw" strokeLinejoin="round">
            <path
              d="M37 72Q33 84 19 78C12 75 6 67 6 59C6 46 23 45 26 57L28 64"
              stroke={pet.ink}
              strokeWidth="2.6"
              fill={pet.fur}
              strokeLinecap="round"
            />
            <g transform="rotate(-16 15 61)" fill={shape === "ball" ? "#884934" : "#f2969e"}>
              <ellipse cx="16" cy="63" rx="5" ry="4" />
              <circle cx="11" cy="57" r="1.5" />
              <circle cx="16" cy="55" r="1.5" />
              <circle cx="21" cy="57" r="1.5" />
            </g>
          </g>
          <path
            className="hello-lines"
            d="M4 43L7 46M3 52L5 53"
            stroke="#2564d6"
            strokeWidth="2.8"
            strokeLinecap="round"
          />
        </>
      );
  }
}

// Both dock and settings previews render exactly the same pose.
export function Greeter({ shape }: { /** Artwork selected in preferences. */ shape: Shape }) {
  if (shape in stoneFriends) return <StoneFriend shape={shape as keyof typeof stoneFriends} />;
  const classic = shape as keyof typeof companions;
  return (
    <span aria-hidden="true" className="greeter">
      <img src={companions[classic].icon} alt="" draggable={false} />
      <svg viewBox="0 0 100 96" fill="none">
        <Greeting shape={classic} />
      </svg>
    </span>
  );
}
