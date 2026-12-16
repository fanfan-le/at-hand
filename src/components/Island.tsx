import { Search } from "lucide-react";
import logo from "../../assets/icon.svg";
import { summon } from "../launcher";

export function Island({ onOpen }: { onOpen: () => void }) {
  return (
    <button className="island" onClick={onOpen} title={`打开闪找 · ${summon}`} aria-label="打开闪找">
      <img src={logo} alt="" draggable={false} />
      <b>闪找</b>
      <Search size={14} />
    </button>
  );
}
