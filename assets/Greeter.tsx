import "./companion.css";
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

export const dockShapes = { ...stoneFriends, ...otherFriends };
export type Shape = keyof typeof dockShapes;
export const shapeKeys = Object.keys(dockShapes) as Shape[];
export const companionGroups = [
  { label: "石犀伙伴", keys: Object.keys(stoneFriends) as Shape[] },
  { label: "个性伙伴", keys: Object.keys(otherFriends) as Shape[] },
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
