// Adapted from Liquid Glass Workbench, pixel-pet.js @ ee0e7ef (MIT).
// The complete copyright and license ship in public/liquid-glass-workbench-LICENSE.txt.
export const pixelPets = {
  cybercat: {
    name: '赛博像素猫',
    palette: {
      '.': null,
      'o': '#1e1b2e',
      'c': '#f1f5f9',
      's': '#cbd5e1',
      'p': '#ff7eb6',
      'e': '#00f5ff',
      'w': '#ffffff',
      'y': '#ffe600',
    },
    grid: [
      '................',
      '..oo........oo..',
      '.opco......ocpo.',
      '.opcco....ocppo.',
      '.occcccccccccco.',
      '.occcccccccccco.',
      '.occewccccwecco.',
      '.occeeccceeecco.',
      '.occcccppccccco.',
      '..occcccccccco..',
      '..ooyyyyyyyyoo..',
      '..osccccccccso..',
      '..osccccccccso..',
      '...osccccccso...',
      '...oo......oo...',
      '................',
    ],
    quotes: {
      pet: ['喵呜~ ♥', '呼噜呼噜…', '再摸一下！', '状态拉满喵！'],
      hang: ['挂在上面晒月亮', '猫爪稳如泰山喵'],
      peek: ['暗中观察喵…', '有小鱼干吗？'],
      nap: ['Zzz… 代码好暖', '趴一会儿喵~'],
      typing: ['找找看喵', '搜索中…'],
      thinking: ['雷达启动喵…', '思考中…'],
      drop: ['猫咪永不摔跤！', '轻盈滑翔喵~'],
      bounce: ['喵！反弹！', '软爪缓冲！'],
    },
  },
  bitbot: {
    name: '比特机器人',
    palette: {
      '.': null,
      'a': '#ffe600',
      'o': '#1e293b',
      'm': '#94a3b8',
      'l': '#e2e8f0',
      'd': '#0f172a',
      'e': '#00f5ff',
      'p': '#ff1e8e',
    },
    grid: [
      '.......aa.......',
      '.......mm.......',
      '...oooooooooo...',
      '..ollllllllllo..',
      '..oddddddddddo..',
      '..oddeeddeeddo..',
      '..oddeeddeeddo..',
      '..oddddddddddo..',
      '...oooooooooo...',
      '....ommmmmmo....',
      '..oommmppmmmoo..',
      '..oommmppmmmoo..',
      '...ommmmmmmmo...',
      '....oo....oo....',
      '...ooo....ooo...',
      '................',
    ],
    quotes: {
      pet: ['哔哔！开心+100', '电力满格！⚡', '系统心情极佳'],
      hang: ['磁力吸附已开启', '高空巡检中…'],
      peek: ['拖入暂存', '右键看口袋'],
      nap: ['进入低功耗休眠…', 'Zzz… 0101…'],
      typing: ['查找中…', '搜索中…'],
      thinking: ['处理中…', '请稍等…'],
      drop: ['反重力减速开启！', '抛物线计算完成'],
      bounce: ['弹性碰撞检测！', '外壳完好无损'],
    },
  },
  slime: {
    name: '像素史莱姆',
    palette: {
      '.': null,
      'o': '#0369a1',
      'c': '#38bdf8',
      'l': '#bae6fd',
      'w': '#ffffff',
      'e': '#0f172a',
      'b': '#f472b6',
    },
    grid: [
      '................',
      '................',
      '.....oooooo.....',
      '...oolllllloo...',
      '..olwwccccccoo..',
      '.olwcccccccccco.',
      '.occcccccccccco.',
      '.occeccccccceco.',
      '.occeccccccceco.',
      '.ocbccccccccbco.',
      '.occcccccccccco.',
      '.occcccccccccco.',
      '..oooooooooooo..',
      '................',
      '................',
      '................',
    ],
    quotes: {
      pet: ['噗叽~ Q弹！', '咕噜咕噜 ♥', '软乎乎！'],
      hang: ['黏在天花板啦！', '吸盘发动~'],
      peek: ['探出半个果冻…', '噗叽？'],
      nap: ['摊成一张饼 Zzz', '融化在代码上…'],
      typing: ['搜一搜', '找找看'],
      thinking: ['咕噜咕噜思考中', '冒泡泡…'],
      drop: ['噗叽——起飞！', '降落伞展开！'],
      bounce: ['Q弹反弹噗叽！', 'duang~'],
    },
  },
};

export type PixelPet = keyof typeof pixelPets;
export type Quote = keyof typeof pixelPets.bitbot.quotes;
export type Act = Quote | "idle" | "walk" | "drag" | "catch";
export function isPixelPet(key: string): key is PixelPet {
  return Object.prototype.hasOwnProperty.call(pixelPets, key);
}

// Short panel hints fit under the sprite. Only the selected tool is used, never the query.
const panelHints = {
  all: "本地搜索",
  quick: "搜常用",
  files: "搜文件",
  clipboard: "搜剪贴板",
  pocket: "口袋筛选",
  vdi: "文件筛选",
  delivery: "投递中",
} as const;

export type PetPanel = keyof typeof panelHints;

export function panelQuote(panel: PetPanel, event: Quote) {
  return event === "pet" ? "拖入暂存" : panelHints[panel];
}

export function pickQuote(shape: PixelPet, event: Quote) {
  const lines = pixelPets[shape].quotes[event];
  return lines[Math.floor(Math.random() * lines.length)];
}

// Compile the 16×16 palette once. Only the eyes, accessories and props change at runtime.
function paths({ grid, palette }: { grid: string[]; palette: Record<string, string | null> }) {
  const body = new Map<string, string>();
  let eyes = "";
  grid.forEach((line, y) => {
    for (let x = 0; x < line.length; x++) {
      const ch = line[x], fill = palette[ch];
      if (!fill) continue;
      const d = "M" + x + " " + y + "h1v1h-1Z";
      body.set(fill, (body.get(fill) || "") + d);
      if (y >= 5 && y <= 8 && (ch === "e" || ch === "w")) eyes += d;
    }
  });
  return { body: Array.from(body, ([fill, d]) => <path key={fill} fill={fill} d={d}/>), eyes };
}

const sprites = {
  cybercat: paths(pixelPets.cybercat),
  bitbot: paths(pixelPets.bitbot),
  slime: paths(pixelPets.slime),
};

export function PixelSprite({ shape, pose, act = "idle", visor }: {
  shape: PixelPet; pose: "portrait" | "carrying" | "action"; act?: Act; visor?: boolean;
}) {
  const { body, eyes } = sprites[shape];
  const typing = act === "typing";
  return (
    <span className="greeter" data-pet={shape} data-pose={pose} aria-hidden="true">
      <svg className="companion-sprite" viewBox="-3 -3 22 22" shapeRendering="crispEdges">
        {body}
        <path className="bit-blink" d={eyes} fill="#1a1426" opacity={act === "nap" ? 1 : 0}/>
        {visor && act !== "nap" && <g>
          <path d="M3 6h10v2H3z" fill="#00f5ff" opacity=".88"/>
          <path d="M4 6h2v1H4z" fill="white"/><path d="M12 6h1v2h-1z" fill="#ff1e8e"/>
        </g>}
        {act === "hang" && <path fill="#30263f" d="M-1 -2h18v1H-1zM1 -1h2v4H1zM13 -1h2v4h-2z"/>}
        {act === "nap" && <path className="bit-zzz" fill="#458bc7" stroke="white" strokeWidth=".2"
          d="M12 1h3v1h-1v1h-1v1h2v1h-3V3h1V2h-1zM15 -3h3v2h-1v1h1v1h-3v-2h1v-1h-1z"/>}
        {act === "thinking" && <g className="bit-bulb">
          <path fill="#92520d" d="M13 -2h4v4h-1v2h-2V2h-1z"/>
          <path fill="#ffe600" d="M13.5 -1.5h3v3h-3z"/><path fill="white" d="M14 -1h1v1h-1z"/>
        </g>}
        {typing ? <g>
          <path d="M2 12h12v4H2z" fill="#1e293b"/>
          <path className="bit-keys" fill="#00f5ff" d="M3 13h4v1H3z"/>
          <path fill="#ff1e8e" d="M8 13h5v1H8z"/>
        </g> : pose === "carrying" ? <g>
          <path d="M5 9h5v1h1v1h1v6H5z" fill="#fff" stroke="#241933" strokeWidth=".8"/>
          <path fill="#067986" d="M6 12h5v1H6zM6 14h3v1H6z"/>
          <path fill="#523674" d="M3 12h3v2H3zM11 12h3v2h-3z"/>
        </g> : pose === "action" && <path fill="#e42b81" d="M-2 8h2v2h-2zM16 8h2v2h-2zM-1 5h1v2h-1zM16 5h1v2h-1z"/>}
        {(act === "pet" || act === "catch" || act === "bounce") && <g className="bit-spark">
          <path fill="#ff2879" d="M-2 2h1v1h1V2h1v2H0v1h-1V4h-1z"/>
          <path fill="#ffad00" d="M16 1h1v1h1v1h-1v1h-1V3h-1V2h1z"/>
        </g>}
      </svg>
    </span>
  );
}
