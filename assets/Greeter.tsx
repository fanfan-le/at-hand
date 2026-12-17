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
export const dockShapes = {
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

// The pivot is the shoulder. Only the front paw waves, leaving the hit target still.
export function Greeter({
  shape,
}: {
  /** Artwork selected in preferences. */ shape: keyof typeof dockShapes;
}) {
  const pet = dockShapes[shape];
  return (
    <span aria-hidden="true" className="greeter">
      <img src={pet.icon} alt="" draggable={false} />
      <svg viewBox="0 0 100 96" fill="none">
        <g className="hello-paw" strokeLinejoin="round">
          <path
            d="M37 72Q33 84 19 78C12 75 6 67 6 59C6 46 23 45 26 57L28 64"
            stroke={pet.ink}
            strokeWidth="2.6"
            fill={pet.fur}
            strokeLinecap="round"
          />
          {shape === "bot" || shape === "astro" ? (
            <path d="M12 61L16 65L21 57" stroke="#4679c4" strokeLinecap="round" strokeWidth="3" />
          ) : shape === "ghost" || shape === "jelly" ? (
            <path d="M16 54L18 59L23 61L18 63L16 68L14 63L9 61L14 59Z" fill="#fff3a6" stroke={pet.ink} strokeWidth="1.4" />
          ) : shape === "whale" || shape === "frog" || shape === "mushroom" ? (
            <path d="M12 58Q12 53 18 54" stroke="white" strokeLinecap="round" strokeWidth="3" />
          ) : shape === "duck" ? (
            <path
              d="M12 58L17 65M18 56L22 63"
              stroke="#ed9c2a"
              strokeLinecap="round"
              strokeWidth="2.5"
            />
          ) : (
            <g transform="rotate(-16 15 61)" fill={shape === "ball" ? "#884934" : "#f2969e"}>
              <ellipse cx="16" cy="63" rx="5" ry="4" />
              <circle cx="11" cy="57" r="1.5" />
              <circle cx="16" cy="55" r="1.5" />
              <circle cx="21" cy="57" r="1.5" />
            </g>
          )}
        </g>
        <path
          className="hello-lines"
          d="M4 43L7 46M3 52L5 53"
          stroke="#2564d6"
          strokeWidth="2.8"
          strokeLinecap="round"
        />
      </svg>
    </span>
  );
}
