import React, { useState } from "react";
import {
  X,
  FolderPlus,
  Trash2,
  RefreshCw,
  Download,
  Upload,
  CloudDownload,
  ShieldCheck,
} from "lucide-react";
import { open } from "@tauri-apps/plugin-dialog";
import { version } from "../../package.json";
import { api, isTauriEnv, withPicker } from "../api";
import { KeySettings } from "../shot/KeySettings";
import type { ShotKeys } from "../shot/keys";
import { Greeter, stoneFriends, techFriends, animeFriends, pixelFriends } from "../../assets/Greeter";
import { anchor, dockSide, sides, type Side, dockShapes, defaultDock, setDock, type Dock } from "../dock";
import { summon } from "../launcher";
import type { AppSettings, IndexStats, UpdateState } from "../types";
import {
  DEFAULT_CARE_MINUTES,
  MAX_CARE_MINUTES,
  MIN_CARE_MINUTES,
  isCareMinutePreset,
  type CompanionWeekStats,
  type OpenMode,
} from "../companionCare";

interface Props {
  /** Shared screen anchor and floating shape. */
  dock: Dock;
  /** Key bindings last committed successfully. */
  shotKeys: ShotKeys;
  /** Global capture registration failure at startup. */
  shortcutError: string;
  /** Configurable pocket max file limit (default 10). */
  pocketLimit: number;
  /** A pending change must keep all staged references. */
  pocketCount: number;
  /** Await native confirmation before reporting a successful save. */
  onChangePocketLimit: (limit: number) => Promise<void>;
  /** Gentle break reminder interval in minutes (0 disables). */
  careMinutes: number;
  onChangeCareMinutes: (minutes: number) => void;
  /** Choose between non-activating preview, immediate focus and click-only. */
  openMode: OpenMode;
  /** Persist the selected mode and relay it to the island window. */
  onChangeOpenMode: (mode: OpenMode) => void;
  /** Local-only weekly companion activity summary. */
  weekStats: CompanionWeekStats;
  /** Verify OS availability and persist the complete key map. */
  onSaveKeys: (keys:ShotKeys) => Promise<void>;
  settings: AppSettings;
  stats: IndexStats | null;
  updateState: UpdateState;
  /** Jump to the update section when opened via a notification or the tray. */
  focusUpdate: boolean;
  onClose: () => void;
  onSaveSettings: (s: AppSettings) => Promise<void>;
  onCheckUpdate: () => Promise<void>;
  onInstallUpdate: () => Promise<void>;
  onNotify: (msg: string) => void;
  onImported: () => void;
}

export const SettingsModal: React.FC<Props> = ({
  dock,
  shotKeys,
  shortcutError,
  pocketLimit,
  pocketCount,
  onChangePocketLimit,
  careMinutes,
  onChangeCareMinutes,
  openMode,
  onChangeOpenMode,
  weekStats,
  onSaveKeys,
  settings,
  stats,
  updateState,
  focusUpdate,
  onClose,
  onSaveSettings,
  onCheckUpdate,
  onInstallUpdate,
  onNotify,
  onImported,
}) => {
  const backdropPress = React.useRef(false);
  const updateCard = React.useRef<HTMLDivElement>(null);
  React.useLayoutEffect(() => {
    if (focusUpdate) updateCard.current?.scrollIntoView({ block: "start" });
  }, [focusUpdate, updateState.version, updateState.checking]);
  const [keys, changeKeys] = useState(shotKeys);
  const [limitDraft, setLimitDraft] = useState(String(pocketLimit));
  const [careSelect, setCareSelect] = useState<string>(() =>
    isCareMinutePreset(careMinutes) ? String(careMinutes) : "custom",
  );
  const [careCustomDraft, setCareCustomDraft] = useState<string>(() =>
    careMinutes > 0 ? String(careMinutes) : String(DEFAULT_CARE_MINUTES),
  );
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState(shortcutError);
  const [floating, setFloating] = useState(dock);
  const [draft, setDraft] = useState<AppSettings>(settings);
  const [importText, setImportText] = useState("");
  const [showImportBox, setShowImportBox] = useState(false);

  // The system chooser temporarily owns focus; neither success nor cancellation closes settings.
  const pickDirectory = async (onPick: (dir: string) => void) => {
    try {
      const selected = await withPicker(async () => isTauriEnv()
        ? open({ directory: true, multiple: false })
        : window.prompt("请输入文件夹绝对路径：")?.trim());
      if (typeof selected === "string" && selected) onPick(selected);
    } catch (err) {
      setSaveError("无法选择目录 · " + String(err));
    }
  };

  const handleAddWatchDir = async () => {
    await pickDirectory((dir) => {
      if (!draft.watchedDirs.includes(dir)) {
        setDraft((prev) => ({
          ...prev,
          watchedDirs: [...prev.watchedDirs, dir],
        }));
      }
    });
  };

  const handleRemoveWatchDir = (dir: string) => {
    setDraft((prev) => ({
      ...prev,
      watchedDirs: prev.watchedDirs.filter((d) => d !== dir),
    }));
  };

  const handleExport = async () => {
    const json = await api.exportQuickItems();
    await api.copyText(json);
    onNotify("已将全部常用速查清单 JSON 复制到剪贴板，可直接分享给团队导入！");
  };

  const handleImport = async () => {
    if (!importText.trim()) return;
    try {
      const n = await api.importQuickItems(importText);
      onNotify(`成功导入 ${n} 条团队常用速查项！`);
      setImportText("");
      setShowImportBox(false);
      onImported();
    } catch (e) {
      onNotify(`导入失败：${String(e)}`);
    }
  };

  // Check OS availability first. Restore the old bindings if remaining settings fail.
  const handleSave = async () => {
    if (saving) return;
    // Validate the complete number on save. Typing "20" must not apply a temporary limit of 2.
    const capacity = Number(limitDraft);
    if (!Number.isInteger(capacity) || capacity < Math.max(1, pocketCount) || capacity > 50) {
      setSaveError("暂存上限需为 " + Math.max(1, pocketCount) + " 至 50 的整数，不能低于已暂存数量");
      return;
    }
    const nextCareMinutes = careSelect === "custom" ? Number(careCustomDraft) : Number(careSelect);
    if (
      careSelect === "custom" &&
      (!Number.isInteger(nextCareMinutes) ||
        nextCareMinutes < MIN_CARE_MINUTES ||
        nextCareMinutes > MAX_CARE_MINUTES)
    ) {
      setSaveError(`自定义提醒间隔需为 ${MIN_CARE_MINUTES} 至 ${MAX_CARE_MINUTES} 的整数分钟`);
      return;
    }
    setSaving(true);
    let rebound = false;
    try {
      if (keys !== shotKeys || shortcutError) {
        await onSaveKeys(keys);
        rebound = true;
      }
      if (draft !== settings) await onSaveSettings(draft);
      if (floating !== dock) await setDock(floating);
      if (capacity !== pocketLimit) await onChangePocketLimit(capacity);
      if (nextCareMinutes !== careMinutes) onChangeCareMinutes(nextCareMinutes);
      onNotify("设置已保存");
      onClose();
    } catch (e) {
      if (rebound) await onSaveKeys(shotKeys).catch(() => {});
      setSaveError(String(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div role="dialog" aria-modal="true" aria-label="偏好设置" data-companion={floating.shape}
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-800/25 backdrop-blur-sm p-4"
      // Both ends must land on the backdrop. Dragging a scrollbar or selecting text must not dismiss.
      onPointerDown={event => { backdropPress.current = event.button === 0 && event.target === event.currentTarget; }}
      onPointerCancel={() => { backdropPress.current = false; }}
      onClick={event => {
        if (!saving && backdropPress.current && event.target === event.currentTarget) onClose();
        backdropPress.current = false;
      }}
    >
      <div className="w-full max-w-2xl max-h-full flex flex-col rounded-2xl bg-slate-50 border border-white/90 shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-4 py-3 border-b border-slate-300/60 shrink-0">
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-semibold text-slate-950">手边偏好设置</h2>
            <span className="settings-info text-[11px] px-2 py-0.5 rounded-full bg-blue-50 text-blue-800 border border-blue-200">
              100% 本地离线存储
            </span>
          </div>
          <button autoFocus aria-label="关闭设置"
            onClick={onClose}
            className="p-1 rounded-lg text-slate-600 hover:text-slate-950 hover:bg-slate-200/65"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-4 overflow-y-auto text-xs flex-1">
          <section className="dock-options companion-picker">
            <div className="companion-stage">
              <div className="companion-podium" style={{ "--preview-scale": floating.pet_percent / 110 } as React.CSSProperties}>
                <Greeter key={floating.shape} shape={floating.shape} />
              </div>
              <div aria-live="polite">
                <small>悬浮伙伴　/　{String(dockShapes[floating.shape].cell + 1).padStart(2, "0")} · {Object.keys(dockShapes).length}</small>
                <h3>{dockShapes[floating.shape].name}</h3>
                <span>{dockShapes[floating.shape].note}</span>
              </div>
              <button onClick={() => setFloating(defaultDock)}>恢复默认</button>
            </div>
            <div className="pet-size-control">
              <label htmlFor="pet-size">灵宠大小</label>
              <input id="pet-size" type="range" min={90} max={150} step={5} disabled={saving}
                value={floating.pet_percent} aria-valuetext={floating.pet_percent + "%"}
                onChange={event => setFloating({ ...floating, pet_percent: Number(event.target.value) })}/>
              <output htmlFor="pet-size">{floating.pet_percent}%</output>
              <button type="button" disabled={saving || floating.pet_percent === defaultDock.pet_percent}
                onClick={() => setFloating({ ...floating, pet_percent: defaultDock.pet_percent })}>默认大小</button>
            </div>
            <span className="companion-group-label">石犀系列</span>
            <div role="group" aria-label="石犀伙伴" className="stone-options">
              {(Object.keys(stoneFriends) as (keyof typeof stoneFriends)[]).map(shape => (
                <button key={shape} data-companion={shape} aria-pressed={floating.shape === shape}
                  aria-label={stoneFriends[shape].name} title={stoneFriends[shape].note}
                  onClick={() => setFloating({ ...floating, shape })}>
                  <Greeter shape={shape} />
                  <strong>{stoneFriends[shape].name}</strong>
                </button>
              ))}
            </div>
            <span className="companion-group-label">科技伙伴</span>
            <div role="group" aria-label="科技伙伴" className="companion-group">
              {(Object.keys(techFriends) as (keyof typeof techFriends)[]).map(shape => (
                <button key={shape} data-companion={shape} aria-pressed={floating.shape === shape}
                  onClick={() => setFloating({ ...floating, shape })}>
                  <Greeter shape={shape} /><span>{dockShapes[shape].name}</span>
                </button>
              ))}
            </div>
            <span className="companion-group-label">动漫国风伙伴</span>
            <div role="group" aria-label="动漫国风伙伴" className="companion-group">
              {(Object.keys(animeFriends) as (keyof typeof animeFriends)[]).map(shape => (
                <button key={shape} data-companion={shape} aria-pressed={floating.shape === shape}
                  onClick={() => setFloating({ ...floating, shape })}>
                  <Greeter shape={shape} /><span>{dockShapes[shape].name}</span>
                </button>
              ))}
            </div>
            <span className="companion-group-label">复古像素伙伴</span>
            <div role="group" aria-label="复古像素伙伴" className="companion-group">
              {(Object.keys(pixelFriends) as (keyof typeof pixelFriends)[]).map(shape => (
                <button key={shape} data-companion={shape} aria-pressed={floating.shape === shape}
                  onClick={() => setFloating({ ...floating, shape })}>
                  <Greeter shape={shape} /><span>{dockShapes[shape].name}</span>
                </button>
              ))}
            </div>
            <div role="group" aria-label="悬浮位置">
              {(Object.keys(sides) as Side[]).map(side => (
                <button key={side} aria-pressed={dockSide(floating) === side}
                  onClick={() => setFloating(anchor(floating, side))}>
                  {sides[side]}
                </button>
              ))}
            </div>
            <p>{floating.free ? "拖到屏幕任意位置，松手后停在原处。" : "拖动换边，松手贴近最近的屏幕边缘。把微信/桌面文件拖到灵宠身上，它会叼住文件并显示角标。"}</p>
            <div className="companion-care-box">
              <div className="companion-week-line">
                <strong>{dockShapes[floating.shape].name} · 本周陪伴</strong>
                <span>
                  已完成 {weekStats.actions} 次速查 · 叼住 {weekStats.pocketCatches} 个文件 · 少敲约{" "}
                  {weekStats.savedChars.toLocaleString()} 字
                </span>
              </div>
              <div className="companion-care-controls">
                <label>
                  灵宠唤出方式
                  <select value={openMode} onChange={(e) => onChangeOpenMode(e.target.value as OpenMode)}>
                    <option value="preview">悬停预览（推荐）</option>
                    <option value="direct">悬停直接展开</option>
                    <option value="click">仅点击展开</option>
                  </select>
                </label>
                <label>
                  随手口袋上限（1–50）
                  <input
                    type="number"
                    min={Math.max(1, pocketCount)}
                    max={50}
                    value={limitDraft}
                    onChange={(e) => setLimitDraft(e.target.value)}
                  />
                </label>
                <div className="companion-care-field">
                  <label htmlFor="care-minutes-select">柔和护眼 / 喝水提醒</label>
                  <select
                    id="care-minutes-select"
                    value={careSelect}
                    onChange={(e) => {
                      const next = e.target.value;
                      setCareSelect(next);
                      setSaveError("");
                      if (next === "custom") {
                        const parsed = Number(careCustomDraft);
                        if (!Number.isInteger(parsed) || parsed < MIN_CARE_MINUTES || parsed > MAX_CARE_MINUTES) {
                          setCareCustomDraft(String(careMinutes > 0 ? careMinutes : DEFAULT_CARE_MINUTES));
                        }
                      }
                    }}
                  >
                    <option value="0">关闭</option>
                    <option value="30">每 30 分钟</option>
                    <option value="45">每 45 分钟（推荐）</option>
                    <option value="60">每 60 分钟</option>
                    <option value="90">每 90 分钟</option>
                    <option value="custom">自定义</option>
                  </select>
                  {careSelect === "custom" && (
                    <span className="companion-care-custom">
                      每
                      <input
                        type="number"
                        aria-label="自定义提醒分钟数"
                        min={MIN_CARE_MINUTES}
                        max={MAX_CARE_MINUTES}
                        value={careCustomDraft}
                        onChange={(e) => {
                          setCareCustomDraft(e.target.value);
                          setSaveError("");
                        }}
                      />
                      分钟
                    </span>
                  )}
                </div>
              </div>
              <p>{openMode === "preview" ? "悬停片刻即可查看，移开自动收起。点击或滚动面板后保持展开。"
                : openMode === "direct" ? "悬停后直接聚焦搜索框，点击外部或按 Esc 收起。"
                : "鼠标经过时不展开。点击灵宠或按快捷键打开面板。"}</p>
            </div>
          </section>
          <KeySettings value={keys} change={next => { changeKeys(next); setSaveError(""); }} />
          {stats && <div className="text-slate-600">本机索引 · {stats.totalFiles} 个文件　{stats.totalQuickItems} 条常用内容　{stats.totalClipboard} 条剪贴板记录</div>}
          {/* Watched Folders */}
          <div className="p-3.5 rounded-xl bg-white/85 border border-slate-300/60 space-y-2.5">
            <div className="flex items-center justify-between">
              <div>
                <div className="font-semibold text-slate-950">本地监控与全文索引目录</div>
                <div className="text-slate-600 mt-0.5">
                  支持 PDF / Word / Excel / PPT / 代码日志 + 离线图片 OCR（建议加入企微/微信接收目录）
                </div>
              </div>
              <button
                onClick={handleAddWatchDir}
                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-blue-50 text-blue-800 border border-blue-200 hover:bg-blue-100 shrink-0"
              >
                <FolderPlus className="w-3.5 h-3.5" />
                添加目录
              </button>
            </div>
            <div className="space-y-1.5">
              {draft.watchedDirs.map((dir) => (
                <div
                  key={dir}
                  className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-slate-50 border border-slate-300/60 font-mono text-slate-700"
                >
                  <span className="truncate">{dir}</span>
                  <button
                    onClick={() => handleRemoveWatchDir(dir)}
                    className="p-1 text-slate-600 hover:text-rose-700 shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
              {draft.watchedDirs.length === 0 && (
                <div className="text-slate-600 py-2">尚未配置监控目录</div>
              )}
            </div>
          </div>

          {/* Toggles */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <label className="flex items-start gap-2.5 p-3 rounded-xl bg-white/85 border border-slate-300/60 cursor-pointer">
              <input
                type="checkbox"
                checked={draft.enableOcr}
                onChange={(e) => setDraft({ ...draft, enableOcr: e.target.checked })}
                className="mt-0.5 accent-blue-600"
              />
              <div>
                <div className="font-medium text-slate-950">识别图片文字</div>
                <div className="text-slate-600 mt-0.5">使用系统离线 OCR</div>
              </div>
            </label>
            <label className="flex items-start gap-2.5 p-3 rounded-xl bg-white/85 border border-slate-300/60 cursor-pointer">
              <input
                type="checkbox"
                checked={draft.enableClipboard}
                onChange={(e) => setDraft({ ...draft, enableClipboard: e.target.checked })}
                className="mt-0.5 accent-blue-600"
              />
              <div>
                <div className="font-medium text-slate-950">保留剪贴板历史</div>
                <div className="text-slate-600 mt-0.5">过滤常见格式的私钥和令牌</div>
              </div>
            </label>
            <label className="flex items-start gap-2.5 p-3 rounded-xl bg-white/85 border border-slate-300/60 cursor-pointer">
              <input
                type="checkbox"
                checked={draft.hideAfterCopy}
                onChange={(e) => setDraft({ ...draft, hideAfterCopy: e.target.checked })}
                className="mt-0.5 accent-blue-600"
              />
              <div>
                <div className="font-medium text-slate-950">复制后自动隐藏</div>
                <div className="text-slate-600 mt-0.5">用完即走，原地粘贴</div>
              </div>
            </label>
          </div>

          {/* Compliant VDI One-Way Drop Dir */}
          <div className="p-3.5 rounded-xl bg-white/85 border border-slate-300/60 space-y-2">
            <div className="flex items-center gap-1.5 font-semibold text-slate-950">
              <ShieldCheck className="w-4 h-4 text-blue-700" />
              <span>VDI 单向导入目录</span>
            </div>
            <p className="text-slate-600">
              请选择 IT 授权的文件夹。将一组文件拖到悬浮入口，确认后即可投递。
            </p>
            <div className="flex gap-2">
              <input
                type="text"
                value={draft.vdiDropDir}
                onChange={(e) => setDraft({ ...draft, vdiDropDir: e.target.value })}
                placeholder="例如：/Users/xxx/VDI-Import 或 Z:\VDI_Inbox"
                className="flex-1 rounded-lg bg-slate-50 border border-slate-300 px-3 py-1.5 font-mono text-slate-800 focus:outline-none focus:border-sky-500"
              />
              <button
                onClick={() => pickDirectory((d) => setDraft({ ...draft, vdiDropDir: d }))}
                className="px-3 py-1.5 rounded-lg bg-slate-200/65 text-slate-800 hover:bg-slate-200 shrink-0"
              >
                选择目录
              </button>
            </div>
            {draft.vdiRecentDirs.length > 0 && (
              <details className="vdi-history">
                <summary>最近目录 · 选择可切换，移除仅清除记录</summary>
                {draft.vdiRecentDirs.map((dir) => (
                  <div key={dir}>
                    <button title={dir} aria-pressed={draft.vdiDropDir === dir}
                      onClick={() => setDraft({ ...draft, vdiDropDir: dir })}>
                      <span>{dir}</span>
                    </button>
                    <button aria-label={"移除记录 " + dir} title="移除记录"
                      onClick={() => setDraft({ ...draft, vdiRecentDirs: draft.vdiRecentDirs.filter(d => d !== dir) })}>
                      <Trash2 size={14} />
                    </button>
                  </div>
                ))}
              </details>
            )}
          </div>

          {/* Team Share Import/Export */}
          <div className="p-3.5 rounded-xl bg-white/85 border border-slate-300/60 space-y-2.5">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div>
                <div className="font-semibold text-slate-950">分享常用内容</div>
                <div className="text-slate-600 mt-0.5">
                  导出的 JSON 包含全部常用内容，分享前请检查敏感信息。
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={handleExport}
                  className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-200/65 text-slate-800 hover:bg-slate-200"
                >
                  <Upload className="w-3.5 h-3.5" />
                  导出复制 JSON
                </button>
                <button
                  onClick={() => setShowImportBox((v) => !v)}
                  className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-200/65 text-slate-800 hover:bg-slate-200"
                >
                  <Download className="w-3.5 h-3.5" />
                  导入 JSON
                </button>
              </div>
            </div>
            {showImportBox && (
              <div className="space-y-2 pt-1">
                <textarea
                  rows={4}
                  value={importText}
                  onChange={(e) => setImportText(e.target.value)}
                  placeholder="粘贴同事分享的 手边 JSON 清单..."
                  className="w-full rounded-lg bg-slate-50 border border-slate-300 p-2 font-mono text-slate-800 focus:outline-none focus:border-sky-500"
                />
                <button
                  onClick={handleImport}
                  className="px-3 py-1.5 rounded-lg primary-glass"
                >
                  确认导入
                </button>
              </div>
            )}
          </div>

          {/* Software Auto-Update */}
          <div ref={updateCard} className="p-3.5 rounded-xl bg-white/85 border border-slate-300/60 space-y-2">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="min-w-0 break-all">
                <div className="font-semibold text-slate-950 flex items-center gap-2">
                  <CloudDownload className="w-4 h-4 text-blue-700" />
                  <span>软件更新</span>
                </div>
                <div className="text-slate-600 mt-0.5">
                  启动时及之后每小时自动检查，确认后才安装。<br />
                  当前版本：v{version} · 数据库：{stats?.dbPath ?? "-"}
                </div>
              </div>
              <div className="flex items-center gap-2">
                {updateState.available ? (
                  <button
                    onClick={onInstallUpdate}
                    disabled={updateState.downloading || updateState.checking}
                    className="px-3 py-1.5 rounded-lg primary-glass disabled:opacity-50"
                  >
                    {updateState.downloading
                      ? `下载中 ${updateState.progress ?? 0}%`
                      : `立即升级至 v${updateState.version}`}
                  </button>
                ) : (
                  <button
                    onClick={onCheckUpdate}
                    disabled={updateState.checking}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-50 text-blue-800 border border-blue-200 hover:bg-blue-100 disabled:opacity-50"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${updateState.checking ? "animate-spin" : ""}`} />
                    {updateState.checking ? "检查中..." : "检查更新"}
                  </button>
                )}
              </div>
            </div>
            {updateState.upToDate && (
              <div className="text-blue-700">✓ 当前已是最新版本</div>
            )}
            {updateState.available && updateState.body && (
              <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-300/60 text-slate-700 whitespace-pre-line">
                {updateState.body}
              </div>
            )}
            {updateState.error && (
              <div className="text-amber-700">{updateState.error}</div>
            )}
          </div>
        </div>

        <div className="flex items-center justify-between px-4 py-3 border-t border-slate-300/60 shrink-0 text-xs">
          {saveError ? <span role="alert" className="text-rose-700 flex-1">{saveError}</span> : <span className="text-slate-600">
            呼出 <kbd className="px-1.5 py-0.5 rounded bg-slate-200/65 text-slate-800">{summon}</kbd>
          </span>}
          <div className="flex items-center gap-2">
            <button
              onClick={onClose}
              className="px-3 py-1.5 rounded-lg bg-slate-200/65 text-slate-700 hover:bg-slate-200"
            >
              取消
            </button>
            <button
              onClick={handleSave}
              disabled={saving}
              className="px-4 py-1.5 rounded-lg primary-glass"
            >
              保存设置
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
