import "./companion.css";
import { isPixelPet, pixelPets, PixelSprite } from "./PixelPets";
import { BoboPocket, PostPocket } from "./PocketStyles";
import rhinos from "./rhinos.webp";
import friends from "./friends.webp";

// Rows in each sheet share three columns: portrait, approach and successful catch.
const stoneFriends = {
  cloud: { name: "云朵犀", note: "困了就趴一会儿，有文件叫我", style: "毛绒", row: 0, light: "#84b9e1" },
  tide: { name: "潮汐犀", note: "乘浪而来，用角托住你的文件", style: "国风", row: 1, light: "#328abb" },
  axi: { name: "阿犀", note: "文件交给我，保证抱紧", style: "手绘漫画", row: 2, light: "#f27054" },
};

const otherFriends = {
  pixel: { name: "邮差猫", note: "黄围巾一飘，信就送到", style: "像素", row: 0, light: "#efae18" },
  rabbit: { name: "飞兔", note: "护目镜戴好，起跳接住", style: "热血漫画", row: 1, light: "#f66239" },
  maple: { name: "小栗", note: "睡在尾巴里，听到你来就醒", style: "羊毛毡", row: 2, light: "#cd7948" },
  luna: { name: "月水母", note: "带着弯月，轻轻卷起文件", style: "水彩", row: 3, light: "#9689ea" },
  camera: { name: "咔嚓", note: "快门一响，文件收好", style: "黏土", row: 4, light: "#24a6a4" },
};

const bitFriends = {
  cybercat: { name: pixelPets.cybercat.name, note: "踩着键盘，陪你找文件", style: "赛博像素", light: "#00bdc5" },
  bitbot: { name: pixelPets.bitbot.name, note: "磁力吸附已开启", style: "比特像素", light: "#c34394" },
  slime: { name: pixelPets.slime.name, note: "贴上屏幕就变成一张饼", style: "果冻像素", light: "#38bdf8" },
  crt: { name: pixelPets.crt.name, note: "荧光绿屏亮起，极速终端检索", style: "复古终端", light: "#22c55e" },
};

const quirkFriends = {
  capy: { name: pixelPets.capy.name, note: "头顶小橘子，情绪稳得像泡温泉", style: "温泉禅意", light: "#f59e0b" },
  maneki: { name: pixelPets.maneki.name, note: "举爪招财，顺手接住每个好文件", style: "和风开运", light: "#e54837" },
  koi: { name: pixelPets.koi.name, note: "转发这只锦鲤，摸鱼也不丢文件", style: "好运水墨", light: "#f05a37" },
  dragon: { name: pixelPets.dragon.name, note: "青玉祥龙御风镇守，文档直达", style: "国风青绿", light: "#1fa87a" },
  owl: { name: pixelPets.owl.name, note: "夜视全开，深夜加班的书斋搭子", style: "星夜书斋", light: "#5463ab" },
};

export const defaultShape = "pocket";
const pockets = {
  pocket: { name: "小口袋", note: "拉链轻轻一晃，帮你收好文件", style: "珊瑚红", light: "#ff5c53" },
  bobo: { name: "啵啵口袋", note: "柠檬糖扣，收好后弹两下", style: "葡萄果冻", light: "#a272fc" },
  post: { name: "飞信口袋", note: "扑扇小翅膀，把文件当信收", style: "复古漫画", light: "#ffc039" },
};
export const dockShapes = {
  ...pockets, ...stoneFriends, ...otherFriends, ...bitFriends, ...quirkFriends,
};
export type Shape = keyof typeof dockShapes;
export const shapeKeys = Object.keys(dockShapes) as Shape[];
export const companionGroups = [
  { label: "手边口袋", keys: Object.keys(pockets) as Shape[] },
  { label: "石犀伙伴", keys: Object.keys(stoneFriends) as Shape[] },
  { label: "个性伙伴", keys: Object.keys(otherFriends) as Shape[] },
  { label: "比特伙伴", keys: Object.keys(bitFriends) as Shape[] },
  { label: "奇趣灵宠", keys: Object.keys(quirkFriends) as Shape[] },
];

// Match the native aliases in layout.rs so a browser preview also retains its saved coordinates.
const legacyShapes: Record<string, Shape> = {
  peek: "cloud", nap: "cloud", dash: "tide", wish: "axi",
  tab: "pixel", ghost: "pixel", shiba: "pixel",
  pill: "rabbit", duck: "rabbit", frog: "rabbit",
  ball: "maple", panda: "maple", fox: "maple", mushroom: "maple",
  whale: "luna", jelly: "luna", astro: "luna",
  bot: "camera", dino: "camera",
};

export function savedShape(key: unknown): Shape | undefined {
  if (typeof key !== "string") return;
  if (Object.prototype.hasOwnProperty.call(legacyShapes, key)) return legacyShapes[key];
  if (Object.prototype.hasOwnProperty.call(dockShapes, key)) return key as Shape;
}

type Pose = "portrait" | "action" | "carrying";

export function companionPose(shape: Shape, approaching: boolean, loaded: boolean, sleeping = false): Pose {
  if (approaching) return shape === "cloud" ? "carrying" : "action";
  if (loaded) return "carrying";
  return sleeping && shape === "cloud" ? "action" : "portrait";
}

export function Greeter({ shape, pose = "portrait" }: { shape: Shape; pose?: Pose }) {
  if (shape === "pocket" || shape === "bobo" || shape === "post") {
    return (
      <span className="greeter" data-pet={shape} data-pose={pose} aria-hidden="true">
        {shape === "bobo" ? <BoboPocket/> : shape === "post" ? <PostPocket/> : <PocketArt pose={pose}/>}
      </span>
    );
  }
  if (isPixelPet(shape)) return <PixelSprite shape={shape} pose={pose} />;
  const column = { portrait: 0, action: 1, carrying: 2 }[pose];
  const stone = shape in stoneFriends;
  const rows = stone ? 3 : 5;
  return (
    <span className="greeter" data-pet={shape} data-pose={pose} aria-hidden="true">
      <span className="companion-sprite" style={{
        backgroundImage: "url(" + (stone ? rhinos : friends) + ")",
        backgroundSize: "300% " + rows * 100 + "%",
        backgroundPosition: column * 50 + "% " + dockShapes[shape].row * 100 / (rows - 1) + "%",
      }} />
    </span>
  );
}

// The approved desktop silhouette and the website illustration share the same face and zipper.
export function PocketArt({ pose = "portrait", hero = false }: { pose?: Pose; hero?: boolean }) {
  const loaded = hero || pose === "carrying";
  const open = pose === "action";
  const transform = hero ? "translate(1 35) rotate(-10 230 190) scale(3.4)" : "rotate(-10 70 70)";
  return (
    <svg className={hero ? "hero-pocket" : "companion-sprite"} aria-hidden="true"
      viewBox={hero ? "0 0 500 445" : "0 0 140 140"}>
      <g transform={transform}>
        <path fill="#bb211e" transform={open ? "translate(0 -10)" : undefined}
          d={hero ? "M17 46Q16 36 27 35L109 31Q123 31 124 43L128 70H17Z"
            : "M25 47Q24 34 36 33L102 29Q115 29 116 42L118 70H25Z"}/>
      </g>
      {loaded && <g transform={hero ? undefined : "translate(9 1) scale(.23)"}>
        <g transform="translate(190 123) rotate(-14)">
          <rect x="-65" y="-53" width="132" height="97" rx="14" fill="#ffd074"/>
          <path d="M-40-28H10M-40-8H38M-40 12H25" stroke="#b57220" strokeWidth="8" strokeLinecap="round"/>
        </g>
        <g transform="translate(324 82) rotate(13)">
          <rect x="-53" y="-46" width="103" height="92" rx="11" fill="#e2f2ee"/>
          <path d="M-46 22L-12-10L5 5L18-9L43 19V29H-46" fill="#45b8ac"/>
          <circle cx="19" cy="-23" r="9" fill="#ff8d58"/>
        </g>
      </g>}
      <g transform={transform}>
        <rect x={hero ? 11 : 21} y={hero ? 42 : 40} width={hero ? 118 : 98}
          height={hero ? 66 : 70} rx={hero ? 21 : 22} fill="#ff5c53"/>
        <g transform={hero ? "translate(51 74)" : "translate(58 74)"} fill="#432215">
          <g className="pocket-eyes"><circle cx="-15" r="3.8"/><circle cx="15" r="3.8"/></g>
          <path d="M-6 7Q0 15 6 7" stroke="#432215" strokeWidth="3.6" strokeLinecap="round" fill="none"/>
        </g>
        <g transform={hero ? "rotate(-15 107 41)" : "translate(-8 -2) rotate(-15 107 41)"}>
          <g className="pocket-pull">
            <rect x="99" y="36" width="15" height="29" rx="7" fill="#39d6d2"/>
            <circle cx="106" cy="58" r="3.4" fill="#cc332c"/>
          </g>
        </g>
      </g>
    </svg>
  );
}
