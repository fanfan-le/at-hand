import React, { useEffect, useLayoutEffect, useState } from "react";
import {
  X,
  FolderPlus,
  Trash2,
  RefreshCw,
  Download,
  Upload,
  CloudDownload,
  ShieldCheck,
  Sparkles,
  Keyboard,
  FolderSearch,
  Database,
  Power,
  type LucideIcon,
} from "lucide-react";
import { listen } from "@tauri-apps/api/event";
import { open } from "@tauri-apps/plugin-dialog";
import { version } from "../../package.json";
import { api, isTauriEnv, withPicker } from "../api";
import { KeySettings } from "../shot/KeySettings";
import type { ShotKeys } from "../shot/keys";
import { isPixelPet } from "../../assets/PixelPets";
import { CompanionFace } from "../../assets/CompanionFace";
import { Greeter, companionGroups, shapeKeys } from "../../assets/Greeter";
import { anchor, dockSide, sides, type Side, dockShapes, defaultDock, setDock, type Dock } from "../dock";
import { formatSummonKey, isSummonDisabled, summonChord, validateSummonKey } from "../launcher";
import type { AppSettings, DiscoveredDir, IndexStats, UpdateState } from "../types";
import {
  DEFAULT_CARE_MINUTES,
  MAX_CARE_MINUTES,
  MIN_CARE_MINUTES,
  isCareMinutePreset,
  type CompanionWeekStats,
  type OpenMode,
} from "../companionCare";

type SettingsTab = "companion" | "shortcuts" | "indexing" | "data";

const SETTINGS_TABS: { id: SettingsTab; label: string; icon: LucideIcon }[] = [
  { id: "companion", label: "灵宠与交互", icon: Sparkles },
  { id: "shortcuts", label: "快捷键", icon: Keyboard },
  { id: "indexing", label: "索引与 VDI", icon: FolderSearch },
  { id: "data", label: "数据与更新", icon: Database },
];

interface Props {
  /** Shared screen anchor and floating shape. */
  dock: Dock;
  /** Key bindings last committed successfully. */
  shotKeys: ShotKeys;
  /** Only the shortcuts that could not be registered globally. */
  localShortcuts: readonly string[];
  /** Startup/registration conflict message for the global summon shortcut, if any. */
  summonConflict?: string | null;
  /** Clear summon conflict warning after a successful rebind. */
  onClearSummonConflict?: () => void;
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
  /** Enable/disable proactive companion clipboard sense whispers. */
  senseEnabled: boolean;
  /** Persist clipboard sense toggle and sync to the island window. */
  onChangeSenseEnabled: (enabled: boolean) => void;
  /** Local-only weekly companion activity summary. */
  weekStats: CompanionWeekStats;
  /** Verify OS availability and persist the complete key map. */
  onSaveKeys: (keys: ShotKeys, restore?: boolean) => Promise<void>;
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
  localShortcuts,
  summonConflict,
  onClearSummonConflict,
  pocketLimit,
  pocketCount,
  onChangePocketLimit,
  careMinutes,
  onChangeCareMinutes,
  openMode,
  onChangeOpenMode,
  senseEnabled,
  onChangeSenseEnabled,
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
  const desktop = isTauriEnv();
  const backdropPress = React.useRef(false);
  const contentRef = React.useRef<HTMLDivElement>(null);
  const updateCard = React.useRef<HTMLDivElement>(null);
  const [tab, setTab] = useState<SettingsTab>(() => (focusUpdate ? "data" : "companion"));
  const selectTab = (next: SettingsTab) => {
    setTab(next);
    contentRef.current?.scrollTo({ top: 0 });
  };
  useEffect(() => {
    if (focusUpdate) setTab("data");
  }, [focusUpdate]);
  useLayoutEffect(() => {
    if (focusUpdate && tab === "data") updateCard.current?.scrollIntoView({ block: "start" });
  }, [focusUpdate, tab, updateState.version, updateState.checking]);

  const [keys, changeKeys] = useState(shotKeys);
  const [limitDraft, setLimitDraft] = useState(String(pocketLimit));
  const [openModeDraft, setOpenModeDraft] = useState<OpenMode>(openMode);
  const [senseDraft, setSenseDraft] = useState(senseEnabled);
  const [autostartDraft, setAutostartDraft] = useState(false);
  const [autostartLoaded, setAutostartLoaded] = useState(!desktop);
  const [discoveredDirs, setDiscoveredDirs] = useState<DiscoveredDir[] | null>(null);
  const [discovering, setDiscovering] = useState(false);
  const [careSelect, setCareSelect] = useState<string>(() =>
    isCareMinutePreset(careMinutes) ? String(careMinutes) : "custom",
  );
  const [careCustomDraft, setCareCustomDraft] = useState<string>(() =>
    careMinutes > 0 ? String(careMinutes) : String(DEFAULT_CARE_MINUTES),
  );
  const [recordingSummon, setRecordingSummon] = useState(false);
  const [summonWarning, setSummonWarning] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [bindingError, setBindingError] = useState("");
  const [confirmDiscard, setConfirmDiscard] = useState(false);

  const updateKeys = React.useCallback((next: ShotKeys) => {
    changeKeys(next);
    setBindingError("");
    setConfirmDiscard(false);
  }, []);

  const [floating, setFloating] = useState(dock);
  const pixel = floating.pixel ?? { speech: true, visor: false };
  const [draft, setDraft] = useState<AppSettings>(settings);
  const committed = React.useRef({
    settings,
    dock,
    pocketLimit,
    careMinutes,
    openMode,
    senseEnabled,
    autostart: false,
  });
  const [importText, setImportText] = useState("");
  const [showImportBox, setShowImportBox] = useState(false);

  useEffect(() => {
    if (!desktop) return;
    let alive = true;
    void api
      .getAutostart()
      .then((enabled) => {
        if (!alive) return;
        committed.current.autostart = enabled;
        setAutostartDraft(enabled);
        setAutostartLoaded(true);
      })
      .catch(() => {
        if (alive) setAutostartLoaded(true);
      });
    return () => {
      alive = false;
    };
  }, [desktop]);

  // Capture a custom global summon shortcut cleanly without collapsing the launcher.
  useLayoutEffect(() => {
    if (!recordingSummon) return;
    let finished = false;
    const cancel = () => {
      if (finished) return;
      finished = true;
      setRecordingSummon(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (finished) return;
      if (e.key === "Tab") return cancel();
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      if (e.key === "Escape") return cancel();
      if (
        e.repeat ||
        ["Shift", "Control", "Alt", "AltGraph", "Meta", "OS"].includes(e.key) ||
        /^(Shift|Control|Alt|Meta)(Left|Right)$/.test(e.code)
      ) {
        return;
      }
      const next = summonChord(e);
      cancel();
      const issue = validateSummonKey(next);
      if (issue) {
        setSummonWarning(issue);
        return;
      }
      setSummonWarning("");
      setConfirmDiscard(false);
      setDraft((prev) => ({ ...prev, shortcut: next }));
    };
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest("[data-recording-shortcut]")) return;
      cancel();
    };
    void api.setSummonRecording(true).catch(() => {});
    const offPressed = desktop
      ? listen("summon-key-pressed", () => {
          // Pressing the currently active summon shortcut keeps it as-is and ends recording.
          cancel();
        })
      : null;
    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("blur", cancel);
    return () => {
      finished = true;
      void api.setSummonRecording(false).catch(() => {});
      void offPressed?.then((off) => off());
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("blur", cancel);
    };
  }, [recordingSummon, desktop]);

  const effectiveCareMinutes =
    careSelect === "custom" ? Number(careCustomDraft) : Number(careSelect);

  const dirty =
    JSON.stringify(draft) !== JSON.stringify(committed.current.settings) ||
    JSON.stringify(floating) !== JSON.stringify(committed.current.dock) ||
    JSON.stringify(keys) !== JSON.stringify(shotKeys) ||
    limitDraft !== String(committed.current.pocketLimit) ||
    effectiveCareMinutes !== committed.current.careMinutes ||
    openModeDraft !== committed.current.openMode ||
    senseDraft !== committed.current.senseEnabled ||
    (autostartLoaded && autostartDraft !== committed.current.autostart);

  const requestClose = React.useCallback(() => {
    if (saving) return;
    if (dirty) {
      setConfirmDiscard(true);
      return;
    }
    onClose();
  }, [saving, dirty, onClose]);

  // Own Escape so unsaved edits prompt before discarding.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.isComposing || e.defaultPrevented) return;
      if (document.querySelector("[data-recording-shortcut]")) return;
      e.preventDefault();
      if (confirmDiscard) setConfirmDiscard(false);
      else requestClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [confirmDiscard, requestClose]);

  const pickDirectory = async (onPick: (dir: string) => void) => {
    try {
      const selected = await withPicker(async () =>
        desktop
          ? open({ directory: true, multiple: false })
          : window.prompt("请输入文件夹绝对路径：")?.trim(),
      );
      if (typeof selected === "string" && selected) {
        setConfirmDiscard(false);
        onPick(selected);
      }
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
    setConfirmDiscard(false);
    setDraft((prev) => ({
      ...prev,
      watchedDirs: prev.watchedDirs.filter((d) => d !== dir),
    }));
  };

  const handleDiscoverDirs = async () => {
    if (discovering) return;
    setDiscovering(true);
    try {
      const list = await api.discoverChatDirs();
      setDiscoveredDirs(list);
      if (!list.length) onNotify("未检测到常见办公软件文件目录，可手动添加");
    } catch (err) {
      setSaveError("自动发现目录失败 · " + String(err));
    } finally {
      setDiscovering(false);
    }
  };

  const addDiscoveredPaths = (paths: string[]) => {
    const additions = paths.filter((p) => !draft.watchedDirs.includes(p));
    if (!additions.length) return;
    setConfirmDiscard(false);
    setDraft((prev) => ({
      ...prev,
      watchedDirs: [...prev.watchedDirs, ...additions],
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

  const handleSave = async () => {
    if (saving) return;
    setConfirmDiscard(false);
    const capacity = Number(limitDraft);
    if (!Number.isInteger(capacity) || capacity < Math.max(1, pocketCount) || capacity > 50) {
      setTab("companion");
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
      setTab("companion");
      setSaveError(`自定义提醒间隔需为 ${MIN_CARE_MINUTES} 至 ${MAX_CARE_MINUTES} 的整数分钟`);
      return;
    }
    const summonCheck = validateSummonKey(draft.shortcut || "Alt+Space");
    if (summonCheck) {
      selectTab("shortcuts");
      setSummonWarning(summonCheck);
      return;
    }
    setSaveError("");
    setSummonWarning("");
    setSaving(true);
    let reboundShot = false;
    let rejectedKeys = false;
    let rejectedSummon = "";
    const saved = committed.current;
    const summonChanged =
      (draft.shortcut || "Alt+Space") !== (saved.settings.shortcut || "Alt+Space");
    try {
      let nextSettings = draft;
      if (desktop && (summonChanged || summonConflict)) {
        try {
          const bound = await api.bindSummonKey(draft.shortcut || "Alt+Space");
          nextSettings = { ...draft, shortcut: bound };
          setDraft(nextSettings);
          onClearSummonConflict?.();
        } catch (err) {
          rejectedSummon = String(err);
          // Never block saving unrelated settings (pet, VDI, screenshot keys, etc.) when an
          // unchanged default shortcut like Alt+Space is occupied by another application.
          nextSettings = { ...draft, shortcut: saved.settings.shortcut };
        }
      }
      if (keys !== shotKeys) {
        try {
          await onSaveKeys(keys);
          setBindingError("");
          reboundShot = true;
        } catch (error) {
          rejectedKeys = true;
          selectTab("shortcuts");
          setBindingError(String(error));
        }
      }
      const changedOther =
        JSON.stringify(nextSettings) !== JSON.stringify(saved.settings) ||
        JSON.stringify(floating) !== JSON.stringify(saved.dock) ||
        capacity !== saved.pocketLimit ||
        nextCareMinutes !== saved.careMinutes ||
        openModeDraft !== saved.openMode ||
        senseDraft !== saved.senseEnabled ||
        (autostartLoaded && autostartDraft !== saved.autostart);

      if (JSON.stringify(nextSettings) !== JSON.stringify(saved.settings)) {
        await onSaveSettings(nextSettings);
        saved.settings = nextSettings;
      }
      if (JSON.stringify(floating) !== JSON.stringify(saved.dock)) {
        await setDock(floating);
        saved.dock = floating;
      }
      if (capacity !== saved.pocketLimit) {
        await onChangePocketLimit(capacity);
        saved.pocketLimit = capacity;
      }
      if (nextCareMinutes !== saved.careMinutes) {
        onChangeCareMinutes(nextCareMinutes);
        saved.careMinutes = nextCareMinutes;
      }
      if (openModeDraft !== saved.openMode) {
        onChangeOpenMode(openModeDraft);
        saved.openMode = openModeDraft;
      }
      if (senseDraft !== saved.senseEnabled) {
        onChangeSenseEnabled(senseDraft);
        saved.senseEnabled = senseDraft;
      }
      if (desktop && autostartLoaded && autostartDraft !== saved.autostart) {
        const applied = await api.setAutostart(autostartDraft);
        saved.autostart = applied;
        setAutostartDraft(applied);
      }
      if (rejectedSummon && summonChanged) {
        selectTab("shortcuts");
        setSummonWarning(rejectedSummon);
        setSaveError(rejectedSummon);
        if (changedOther) onNotify("其他设置已保存，呼出快捷键仍用原配置");
        return;
      }
      if (rejectedKeys) {
        if (changedOther) onNotify("其他设置已保存，截图快捷键仍用原配置");
        return;
      }
      if (rejectedSummon) {
        onNotify("设置已保存（呼出快捷键仍被占用，可在「快捷键」更换或关闭）");
        onClose();
        return;
      }
      onNotify("设置已保存");
      onClose();
    } catch (e) {
      if (reboundShot) await onSaveKeys(shotKeys, true).catch(() => {});
      setSaveError(String(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="偏好设置"
      data-companion={floating.shape}
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-800/25 backdrop-blur-sm p-4"
      onPointerDown={(event) => {
        backdropPress.current = event.button === 0 && event.target === event.currentTarget;
      }}
      onPointerCancel={() => {
        backdropPress.current = false;
      }}
      onClick={(event) => {
        if (!saving && backdropPress.current && event.target === event.currentTarget) requestClose();
        backdropPress.current = false;
      }}
    >
      <div className="w-full max-w-2xl max-h-full flex flex-col rounded-2xl bg-slate-50 border border-white/90 shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-4 py-3 border-b border-slate-300/60 shrink-0">
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-semibold text-slate-950">手边偏好设置</h2>
            <span className="settings-info text-[11px] px-2 py-0.5 rounded-full bg-wash text-accent border border-edge">
              100% 本地离线存储
            </span>
          </div>
          <button
            autoFocus
            aria-label="关闭设置"
            title="关闭设置 (Esc)"
            onClick={requestClose}
            className="p-1 rounded-lg text-slate-600 hover:text-slate-950 hover:bg-slate-200/65"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="settings-tabs" role="tablist" aria-label="设置分组">
          {SETTINGS_TABS.map(({ id, label, icon: Icon }) => {
            const hasAlert =
              (id === "shortcuts" && Boolean(summonConflict || localShortcuts.length || bindingError || summonWarning)) ||
              (id === "data" && Boolean(updateState.available));
            return (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={tab === id}
                onClick={() => selectTab(id)}
              >
                <Icon size={14} />
                <span>{label}</span>
                {hasAlert && <i className="settings-tab-dot" aria-hidden="true" />}
              </button>
            );
          })}
        </div>

        <div ref={contentRef} className="settings-content p-4 space-y-4 overflow-y-auto text-xs flex-1">
          {tab === "companion" && (
            <section className="dock-options companion-picker">
              <div className="companion-stage">
                <div
                  className="companion-podium"
                  style={{ "--preview-scale": floating.pet_percent / 110 } as React.CSSProperties}
                >
                  <CompanionFace key={floating.shape} shape={floating.shape} pixel={pixel} />
                </div>
                <div aria-live="polite">
                  <small>
                    悬浮伙伴　/　{String(shapeKeys.indexOf(floating.shape) + 1).padStart(2, "0")} ·{" "}
                    {shapeKeys.length}
                  </small>
                  <h3>{dockShapes[floating.shape].name}</h3>
                  <span>{dockShapes[floating.shape].note}</span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setConfirmDiscard(false);
                    setFloating(defaultDock);
                  }}
                >
                  恢复默认
                </button>
              </div>
              <div className="pet-size-control">
                <label htmlFor="pet-size">灵宠大小</label>
                <input
                  id="pet-size"
                  type="range"
                  min={90}
                  max={150}
                  step={5}
                  disabled={saving}
                  value={floating.pet_percent}
                  aria-valuetext={floating.pet_percent + "%"}
                  onChange={(event) => {
                    setConfirmDiscard(false);
                    setFloating({ ...floating, pet_percent: Number(event.target.value) });
                  }}
                />
                <output htmlFor="pet-size">{floating.pet_percent}%</output>
                <button
                  type="button"
                  disabled={saving || floating.pet_percent === defaultDock.pet_percent}
                  onClick={() => {
                    setConfirmDiscard(false);
                    setFloating({ ...floating, pet_percent: defaultDock.pet_percent });
                  }}
                >
                  默认大小
                </button>
              </div>
              {companionGroups.map(({ label, keys: groupKeys }) => (
                <React.Fragment key={label}>
                  <span className="companion-group-label">{label}</span>
                  <div
                    role="group"
                    aria-label={label}
                    className="companion-group"
                    data-count={groupKeys.length}
                  >
                    {groupKeys.map((shape) => (
                      <button
                        type="button"
                        key={shape}
                        data-companion={shape}
                        aria-pressed={floating.shape === shape}
                        aria-label={dockShapes[shape].name}
                        title={dockShapes[shape].note}
                        onClick={() => {
                          setConfirmDiscard(false);
                          setFloating({ ...floating, shape });
                        }}
                      >
                        <Greeter shape={shape} />
                        <strong>{dockShapes[shape].name}</strong>
                      </button>
                    ))}
                  </div>
                </React.Fragment>
              ))}
              {isPixelPet(floating.shape) && (
                <div role="group" aria-label="像素灵宠互动">
                  <button
                    type="button"
                    aria-pressed={pixel.speech}
                    onClick={() => {
                      setConfirmDiscard(false);
                      setFloating({ ...floating, pixel: { ...pixel, speech: !pixel.speech } });
                    }}
                  >
                    对话气泡
                  </button>
                  <button
                    type="button"
                    aria-pressed={pixel.visor}
                    onClick={() => {
                      setConfirmDiscard(false);
                      setFloating({ ...floating, pixel: { ...pixel, visor: !pixel.visor } });
                    }}
                  >
                    霓虹护目镜
                  </button>
                </div>
              )}
              <div role="group" aria-label="悬浮位置">
                {(Object.keys(sides) as Side[]).map((side) => (
                  <button
                    type="button"
                    key={side}
                    aria-pressed={dockSide(floating) === side}
                    onClick={() => {
                      setConfirmDiscard(false);
                      setFloating(anchor(floating, side));
                    }}
                  >
                    {sides[side]}
                  </button>
                ))}
              </div>
              <p>拖到空白处自由摆放，靠近边缘自动停靠。顶部松手开伞，按住 Shift 松手可直接停靠。</p>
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
                    <select
                      value={openModeDraft}
                      onChange={(e) => {
                        setConfirmDiscard(false);
                        setOpenModeDraft(e.target.value as OpenMode);
                      }}
                    >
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
                      onChange={(e) => {
                        setConfirmDiscard(false);
                        setLimitDraft(e.target.value);
                      }}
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
                        setConfirmDiscard(false);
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
                            setConfirmDiscard(false);
                          }}
                        />
                        分钟
                      </span>
                    )}
                  </div>
                </div>
                <p>
                  {openModeDraft === "preview"
                    ? "悬停片刻即可查看，移开自动收起。点击或滚动面板后保持展开。"
                    : openModeDraft === "direct"
                      ? "悬停后直接聚焦搜索框，点击外部或按 Esc 收起。"
                      : "鼠标经过时不展开。点击灵宠或按快捷键打开面板。"}
                </p>
                <label className="settings-autostart-row">
                  <input
                    type="checkbox"
                    disabled={saving}
                    checked={senseDraft}
                    onChange={(e) => {
                      setConfirmDiscard(false);
                      setSenseDraft(e.target.checked);
                    }}
                  />
                  <Sparkles size={13} />
                  <span>灵宠复制感知气泡（复制时间戳 / JSON / 含参链接 / 敏感信息时轻提示快捷处理）</span>
                </label>
                {desktop && (
                  <label className="settings-autostart-row">
                    <input
                      type="checkbox"
                      disabled={!autostartLoaded || saving}
                      checked={autostartDraft}
                      onChange={(e) => {
                        setConfirmDiscard(false);
                        setAutostartDraft(e.target.checked);
                      }}
                    />
                    <Power size={13} />
                    <span>开机自动启动手边（登录后在桌边待命）</span>
                  </label>
                )}
              </div>
            </section>
          )}

          {tab === "shortcuts" && (
            <>
              <section className="dock-options summon-key-box">
                <div>
                  <strong>全局呼出快捷键</strong>
                  <span className="summon-key-actions">
                    {!isSummonDisabled(draft.shortcut) && (
                      <button
                        type="button"
                        onClick={() => {
                          setRecordingSummon(false);
                          setSummonWarning("");
                          setSaveError("");
                          setConfirmDiscard(false);
                          setDraft((prev) => ({ ...prev, shortcut: "none" }));
                        }}
                      >
                        关闭呼出
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setRecordingSummon(false);
                        setSummonWarning("");
                        setSaveError("");
                        setConfirmDiscard(false);
                        setDraft((prev) => ({ ...prev, shortcut: "Alt+Space" }));
                      }}
                    >
                      恢复默认
                    </button>
                  </span>
                </div>
                <p>在任意应用中呼出或隐藏手边面板。支持组合键（如 Alt+Space、Alt+Shift+Space）或 F1–F24，也可关闭仅用桌边灵宠打开。</p>
                <div className="summon-key-row">
                  <button
                    type="button"
                    aria-label="设置全局呼出快捷键"
                    aria-pressed={recordingSummon}
                    data-recording-shortcut={recordingSummon || undefined}
                    onClick={() => {
                      setSummonWarning("");
                      setSaveError("");
                      setRecordingSummon((prev) => !prev);
                    }}
                  >
                    <span>显示 / 隐藏手边</span>
                    <kbd>
                      {recordingSummon ? "请按下新的快捷键…" : formatSummonKey(draft.shortcut)}
                    </kbd>
                  </button>
                </div>
                {(summonWarning || summonConflict) && (
                  <div className="summon-conflict-wrap">
                    <p role="alert" className="text-rose-700 mt-1.5">
                      {summonWarning || summonConflict}
                    </p>
                    <div className="summon-quick-picks" role="group" aria-label="快捷替换呼出快捷键">
                      <span>一键切换：</span>
                      {["Alt+Shift+Space", "Ctrl+Shift+Space", "Alt+Q", "none"].map((candidate) => (
                        <button
                          key={candidate}
                          type="button"
                          onClick={() => {
                            setRecordingSummon(false);
                            setSummonWarning("");
                            setSaveError("");
                            setConfirmDiscard(false);
                            setDraft((prev) => ({ ...prev, shortcut: candidate }));
                          }}
                        >
                          {candidate === "none" ? "关闭全局呼出" : formatSummonKey(candidate)}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </section>
              <KeySettings value={keys} change={updateKeys} localShortcuts={localShortcuts} />
            </>
          )}

          {tab === "indexing" && (
            <>
              {stats && (
                <div className="text-slate-600">
                  本机索引 · {stats.totalFiles} 个文件　{stats.totalQuickItems} 条常用内容　
                  {stats.totalClipboard} 条剪贴板记录（后台自动增量更新）
                </div>
              )}
              <div className="p-3.5 rounded-xl bg-white/85 border border-slate-300/60 space-y-2.5">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div>
                    <div className="font-semibold text-slate-950">本地监控与全文索引目录</div>
                    <div className="text-slate-600 mt-0.5">
                      支持 PDF / Word / Excel / PPT / 代码日志 + 离线图片 OCR（后台自动增量刷新）
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      disabled={discovering}
                      onClick={() => void handleDiscoverDirs()}
                      title="自动识别本机微信、企业微信、钉钉、飞书与常用目录"
                      className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-200/70 text-slate-800 hover:bg-slate-200 shrink-0"
                    >
                      <Sparkles className="w-3.5 h-3.5 text-accent" />
                      {discovering ? "扫描中…" : "一键发现办公目录"}
                    </button>
                    <button
                      type="button"
                      onClick={handleAddWatchDir}
                      className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-wash text-accent border border-edge hover:bg-wash shrink-0"
                    >
                      <FolderPlus className="w-3.5 h-3.5" />
                      添加目录
                    </button>
                  </div>
                </div>
                {discoveredDirs && discoveredDirs.length > 0 && (
                  <div className="discovered-dirs-box">
                    <div className="discovered-dirs-head">
                      <span>已发现本机常见办公目录（点击添加到索引）</span>
                      <div className="flex items-center gap-2">
                        {discoveredDirs.some((d) => !draft.watchedDirs.includes(d.path)) && (
                          <button
                            type="button"
                            className="text-accent font-medium"
                            onClick={() => addDiscoveredPaths(discoveredDirs.map((d) => d.path))}
                          >
                            全部添加
                          </button>
                        )}
                        <button
                          type="button"
                          className="text-slate-500"
                          onClick={() => setDiscoveredDirs(null)}
                        >
                          收起
                        </button>
                      </div>
                    </div>
                    <div className="space-y-1">
                      {discoveredDirs.map((item) => {
                        const added = draft.watchedDirs.includes(item.path);
                        return (
                          <div key={item.path} className="discovered-dir-row">
                            <span className="discovered-dir-app">{item.app}</span>
                            <div className="min-w-0 flex-1">
                              <div className="font-medium text-slate-900 truncate">{item.label}</div>
                              <div className="font-mono text-[11px] text-slate-500 truncate" title={item.path}>
                                {item.path}
                              </div>
                            </div>
                            <button
                              type="button"
                              disabled={added}
                              onClick={() => addDiscoveredPaths([item.path])}
                              className="discovered-dir-btn"
                            >
                              {added ? "已添加" : "+ 添加"}
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
                <div className="space-y-1.5">
                  {draft.watchedDirs.map((dir) => (
                    <div
                      key={dir}
                      className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-slate-50 border border-slate-300/60 font-mono text-slate-700"
                    >
                      <span className="truncate">{dir}</span>
                      <button
                        type="button"
                        aria-label="移除监控目录"
                        title="移除此监控目录"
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

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <label className="flex items-start gap-2.5 p-3 rounded-xl bg-white/85 border border-slate-300/60 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={draft.enableOcr}
                    onChange={(e) => {
                      setConfirmDiscard(false);
                      setDraft({ ...draft, enableOcr: e.target.checked });
                    }}
                    className="mt-0.5"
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
                    onChange={(e) => {
                      setConfirmDiscard(false);
                      setDraft({ ...draft, enableClipboard: e.target.checked });
                    }}
                    className="mt-0.5"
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
                    onChange={(e) => {
                      setConfirmDiscard(false);
                      setDraft({ ...draft, hideAfterCopy: e.target.checked });
                    }}
                    className="mt-0.5"
                  />
                  <div>
                    <div className="font-medium text-slate-950">复制后自动隐藏</div>
                    <div className="text-slate-600 mt-0.5">用完即走，原地粘贴</div>
                  </div>
                </label>
              </div>

              <div className="p-3.5 rounded-xl bg-white/85 border border-slate-300/60 space-y-2">
                <div className="flex items-center gap-1.5 font-semibold text-slate-950">
                  <ShieldCheck className="w-4 h-4 text-accent" />
                  <span>VDI 单向导入目录</span>
                </div>
                <p className="text-slate-600">
                  请选择 IT 授权的文件夹。将一组文件拖到悬浮入口，确认后即可投递。
                </p>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={draft.vdiDropDir}
                    onChange={(e) => {
                      setConfirmDiscard(false);
                      setDraft({ ...draft, vdiDropDir: e.target.value });
                    }}
                    placeholder="例如：/Users/xxx/VDI-Import 或 Z:\VDI_Inbox"
                    className="flex-1 rounded-lg bg-slate-50 border border-slate-300 px-3 py-1.5 font-mono text-slate-800 focus:outline-none focus:border-accent"
                  />
                  <button
                    type="button"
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
                        <button
                          type="button"
                          title={dir}
                          aria-pressed={draft.vdiDropDir === dir}
                          onClick={() => {
                            setConfirmDiscard(false);
                            setDraft({ ...draft, vdiDropDir: dir });
                          }}
                        >
                          <span>{dir}</span>
                        </button>
                        <button
                          type="button"
                          aria-label={"移除记录 " + dir}
                          title="移除记录"
                          onClick={() => {
                            setConfirmDiscard(false);
                            setDraft({
                              ...draft,
                              vdiRecentDirs: draft.vdiRecentDirs.filter((d) => d !== dir),
                            });
                          }}
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    ))}
                  </details>
                )}
              </div>
            </>
          )}

          {tab === "data" && (
            <>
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
                      type="button"
                      onClick={handleExport}
                      className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-200/65 text-slate-800 hover:bg-slate-200"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      导出复制 JSON
                    </button>
                    <button
                      type="button"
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
                      className="w-full rounded-lg bg-slate-50 border border-slate-300 p-2 font-mono text-slate-800 focus:outline-none focus:border-accent"
                    />
                    <button type="button" onClick={handleImport} className="px-3 py-1.5 rounded-lg primary-glass">
                      确认导入
                    </button>
                  </div>
                )}
              </div>

              <div ref={updateCard} className="p-3.5 rounded-xl bg-white/85 border border-slate-300/60 space-y-2">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="min-w-0 break-all">
                    <div className="font-semibold text-slate-950 flex items-center gap-2">
                      <CloudDownload className="w-4 h-4 text-accent" />
                      <span>软件更新</span>
                    </div>
                    <div className="text-slate-600 mt-0.5">
                      启动时及之后每小时自动检查。可跨版本升级，下载前会再次核对最新版。<br />
                      当前版本：v{version} · 数据库：{stats?.dbPath ?? "-"}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {updateState.available ? (
                      <button
                        type="button"
                        onClick={onInstallUpdate}
                        disabled={updateState.downloading || updateState.checking}
                        className="px-3 py-1.5 rounded-lg primary-glass disabled:opacity-50"
                      >
                        {updateState.downloading
                          ? `下载中 ${updateState.progress ?? 0}%`
                          : updateState.checking
                            ? "正在核对最新版…"
                            : `立即升级至 v${updateState.version}`}
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={onCheckUpdate}
                        disabled={updateState.checking}
                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-wash text-accent border border-edge hover:bg-wash disabled:opacity-50"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${updateState.checking ? "animate-spin" : ""}`} />
                        {updateState.checking ? "检查中..." : "检查更新"}
                      </button>
                    )}
                  </div>
                </div>
                {updateState.upToDate && <div className="text-accent">✓ 当前已是最新版本</div>}
                {updateState.available && updateState.body && (
                  <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-300/60 text-slate-700 whitespace-pre-line">
                    {updateState.body}
                  </div>
                )}
                {updateState.error && <div className="text-amber-700">{updateState.error}</div>}
              </div>
            </>
          )}
        </div>

        <div className="flex items-center justify-between px-4 py-3 border-t border-slate-300/60 shrink-0 text-xs gap-2 flex-wrap">
          {confirmDiscard ? (
            <>
              <span role="alert" className="text-amber-800 font-medium flex-1">
                有未保存的设置修改，确定要放弃吗？
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmDiscard(false)}
                  className="px-2.5 py-1.5 rounded-lg bg-slate-200/65 text-slate-700 hover:bg-slate-200"
                >
                  继续编辑
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="px-2.5 py-1.5 rounded-lg bg-rose-50 text-rose-700 border border-rose-200 hover:bg-rose-100"
                >
                  放弃修改
                </button>
                <button
                  type="button"
                  onClick={handleSave}
                  disabled={saving}
                  className="px-3 py-1.5 rounded-lg primary-glass"
                >
                  保存并关闭
                </button>
              </div>
            </>
          ) : (
            <>
              {saveError ? (
                <span role="alert" className="text-rose-700 flex-1">
                  {saveError}
                </span>
              ) : bindingError ? (
                <div className="flex-1 min-w-0 pr-2">
                  <span role="alert" className="text-rose-700">
                    {bindingError}
                  </span>
                  <button type="button" className="ml-2 underline" onClick={() => updateKeys(shotKeys)}>
                    还原快捷键
                  </button>
                </div>
              ) : (
                <span className="text-slate-600">
                  {isSummonDisabled(draft.shortcut) ? (
                    <>呼出快捷键 <kbd className="px-1.5 py-0.5 rounded bg-slate-200/65 text-slate-800">已关闭</kbd></>
                  ) : (
                    <>
                      呼出{" "}
                      <kbd className="px-1.5 py-0.5 rounded bg-slate-200/65 text-slate-800">
                        {formatSummonKey(draft.shortcut)}
                      </kbd>
                    </>
                  )}
                  {dirty && <span className="ml-2 text-accent font-medium">· 有未保存修改</span>}
                </span>
              )}
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={requestClose}
                  className="px-3 py-1.5 rounded-lg bg-slate-200/65 text-slate-700 hover:bg-slate-200"
                >
                  取消
                </button>
                <button
                  type="button"
                  onClick={handleSave}
                  disabled={saving}
                  className="px-4 py-1.5 rounded-lg primary-glass"
                >
                  {saving ? "保存中..." : "保存设置"}
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
