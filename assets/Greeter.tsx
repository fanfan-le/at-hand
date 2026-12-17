import "./companion.css";
import atlas from "./companion-atlas.png";

// Keys are stored by both the Rust client and the web preview. Only the artwork changes.
export const stoneFriends = {
  peek: { name: "探头小犀", note: "挥挥手，打个招呼", cell: 0, light: "#61efff", signal: "wave" },
  nap: { name: "瞌睡小犀", note: "把忙碌调成静音", cell: 1, light: "#cbacff", signal: "sleep" },
  dash: { name: "飞递小犀", note: "有一封信给你", cell: 2, light: "#ff906d", signal: "flight" },
  wish: { name: "星愿小犀", note: "给你留一颗星", cell: 3, light: "#ffda71", signal: "star" },
};

export const companions = {
  ball: { name: "小海獭", note: "捧着一块海蓝晶", cell: 4, light: "#48ecdc", signal: "bubble" },
  pill: { name: "奶糖兔", note: "一只耳朵在听", cell: 5, light: "#ff99c7", signal: "wave" },
  tab: { name: "星星猫", note: "夜色里的小雷达", cell: 6, light: "#ad94ff", signal: "star" },
  panda: { name: "团子熊猫", note: "先吃一口竹子", cell: 7, light: "#adf994", signal: "leaf" },
  fox: { name: "枫叶狐", note: "尾巴藏着一团火", cell: 8, light: "#ff8e52", signal: "flight" },
  dino: { name: "薄荷龙", note: "背上长着薄荷晶", cell: 9, light: "#66eeb2", signal: "leaf" },
  bot: { name: "蓝莓机甲", note: "调到你的频道", cell: 10, light: "#61caff", signal: "wave" },
  duck: { name: "柠檬鸭", note: "蹼尖划过水面", cell: 11, light: "#ffdb59", signal: "bubble" },
  astro: { name: "小宇航员", note: "从月球向你问好", cell: 12, light: "#bba6ff", signal: "star" },
  whale: { name: "海盐鲸", note: "浮上来换口气", cell: 13, light: "#60d9ff", signal: "bubble" },
  jelly: { name: "樱花水母", note: "触须里藏着极光", cell: 14, light: "#ffa9ed", signal: "bubble" },
  ghost: { name: "月光幽灵", note: "悄悄探出小半张脸", cell: 15, light: "#ccb5ff", signal: "sleep" },
  frog: { name: "青柠蛙", note: "荷叶上的观察员", cell: 16, light: "#bcf36f", signal: "leaf" },
  mushroom: { name: "莓果菇", note: "亮起一盏小夜灯", cell: 17, light: "#ff8979", signal: "star" },
  shiba: { name: "橘子柴", note: "等你回来碰个拳", cell: 18, light: "#ffb458", signal: "wave" },
};

export const dockShapes = { ...stoneFriends, ...companions };
export type Shape = keyof typeof dockShapes;

// The final atlas cell is transient drag feedback. Never persist it as a preference.
const courier = { cell: 19, light: "#51f9ec", signal: "flight" };
type Props = {
  /** Stable preference key, or the delivery drone while dragging files. */
  shape: Shape | "courier";
};

// Keep the glow and the greeting independent of the sprite, so the shell never stretches.
export function Greeter({ shape }: Props) {
  const { cell, light, signal } = shape === "courier" ? courier : dockShapes[shape];
  const column = cell % 4;
  const row = Math.floor(cell / 4);
  return (
    <span className="greeter" data-signal={signal} style={{ color: light }} aria-hidden="true">
      <span className="companion-sprite" style={{
        backgroundImage: "url(" + atlas + ")",
        backgroundPosition: (column * 100) / 3 + "% " + row * 25 + "%",
      }} />
      <svg className="companion-signal" viewBox="0 0 100 100" fill="none"
        stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
        {signal === "wave" && <path d="M7 35l-5-3m11-4-6-8m14 2-3-10" />}
        {signal === "sleep" && <path d="M9 31h8l-8 8h8M19 15h12L19 27h12" />}
        {signal === "flight" && <path d="M3 30l21-10-5 18-5-8-11 0 11 0 10-10" />}
        {signal === "star" && <path fill="currentColor" stroke="none" d="M15 9l3 11 10 3-10 3-3 11-3-11-10-3 10-3zM32 4l2 5 5 2-5 2-2 5-2-5-5-2 5-2z" />}
        {signal === "bubble" && <><circle cx="12" cy="28" r="5" /><circle cx="22" cy="15" r="3" /></>}
        {signal === "leaf" && <path d="M6 31Q3 17 22 14Q24 29 6 31L17 21" />}
      </svg>
    </span>
  );
}
