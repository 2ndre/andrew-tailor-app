import React, { useEffect, useMemo, useRef } from "react";
import { ImpactStyle } from "@capacitor/haptics";
import {
  AlertOctagon,
  AlertTriangle,
  BellRing,
  Check,
  CheckCircle2,
  Feather,
  Gamepad2,
  Hammer,
  Hand,
  MousePointerClick,
  Music,
  Printer,
  RotateCcw,
  ScanLine,
  Smartphone,
  Sparkles,
  Volume1,
  Volume2,
  VolumeX,
} from "lucide-react";
import { AppSettings } from "../types";
import {
  SoundTheme,
  playClick,
  playConfirm,
  playError,
  playNotification,
  playScanSuccess,
  playSuccess,
} from "../services/audioService";
import {
  hapticImpact,
  hapticImpactLight,
  hapticImpactMedium,
  hapticNotificationError,
  hapticNotificationSuccess,
  hapticNotificationWarning,
  isHapticsSupportedDevice,
} from "../services/hapticsService";

interface SoundsSettingsTabProps {
  formData: AppSettings;
  setFormData: React.Dispatch<React.SetStateAction<AppSettings>>;
  onLiveSettingsChange?: (settings: Partial<AppSettings>) => void;
}

const SOUND_THEMES: ReadonlyArray<{
  id: SoundTheme;
  label: string;
  desc: string;
  icon: typeof Sparkles;
}> = [
  {
    id: "soft",
    label: "هادئ",
    desc: "نغمات ناعمة",
    icon: Sparkles,
  },
  {
    id: "retro",
    label: "ريترو",
    desc: "ألعاب 8-bit",
    icon: Gamepad2,
  },
  {
    id: "modern",
    label: "عصري",
    desc: "تنبيهات حادة",
    icon: Music,
  },
];

const HAPTIC_LEVELS: ReadonlyArray<{
  id: "light" | "medium" | "heavy";
  label: string;
  icon: typeof Feather;
  impact: ImpactStyle;
}> = [
  {
    id: "light",
    label: "خفيف",
    icon: Feather,
    impact: ImpactStyle.Light,
  },
  {
    id: "medium",
    label: "متوسط",
    icon: Hand,
    impact: ImpactStyle.Medium,
  },
  {
    id: "heavy",
    label: "قوي",
    icon: Hammer,
    impact: ImpactStyle.Heavy,
  },
];

const SoundsSettingsTab: React.FC<SoundsSettingsTabProps> = ({
  formData,
  setFormData,
  onLiveSettingsChange,
}) => {
  const formDataRef = useRef<AppSettings>(formData);
  useEffect(() => {
    formDataRef.current = formData;
  }, [formData]);

  const showHapticsSection = useMemo(() => isHapticsSupportedDevice(), []);

  const soundsEnabled = formData.enableSounds !== false;
  const clickSoundsEnabled = formData.enableClickSounds !== false;
  const notificationSoundsEnabled = formData.enableNotificationSounds !== false;
  const printSoundEnabled = formData.soundOnPrintSuccess !== false;
  const hapticsEnabled = formData.enableHaptics !== false;
  const currentVolume = formData.soundVolume ?? 0.5;
  const currentTheme: SoundTheme = formData.soundTheme || "soft";
  const currentHapticIntensity = formData.hapticIntensity || "medium";

  const applySoundUpdates = (patch: Partial<AppSettings>): AppSettings => {
    const next = { ...formDataRef.current, ...patch };
    formDataRef.current = next;
    setFormData((prev) => ({ ...prev, ...patch }));
    onLiveSettingsChange?.(patch);
    return next;
  };

  const handleResetSoundDefaults = () => {
    const defaults: Partial<AppSettings> = {
      enableSounds: true,
      soundVolume: 0.5,
      soundTheme: "soft",
      enableClickSounds: true,
      enableNotificationSounds: true,
      soundOnPrintSuccess: true,
      enableHaptics: true,
      hapticIntensity: "medium",
    };
    const next = applySoundUpdates(defaults);
    playSuccess(next);
    hapticImpactMedium(next);
  };

  return (
    <div className="space-y-6 animate-fade-in max-w-2xl mx-auto">
      <div className="bg-white dark:bg-slate-800 p-5 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-sm">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 mb-6 border-b border-slate-100 dark:border-slate-700 pb-3">
          <div className="flex items-center gap-2.5">
            <Volume2 size={24} className="text-amber-500 shrink-0" />
            <div>
              <h3 className="font-bold text-lg text-slate-800 dark:text-white">
                الأصوات والتنبيهات
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                تخصيص التجربة الصوتية والاهتزاز للتطبيق
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleResetSoundDefaults}
            className="min-h-[36px] px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-700/70 hover:bg-amber-50 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-200 text-xs font-bold flex items-center gap-1.5 transition"
          >
            <RotateCcw size={14} />
            <span>الافتراضي</span>
          </button>
        </div>

        <div className="space-y-6">
          {/* Main Sound Toggle */}
          <div className="flex justify-between items-center p-4 bg-amber-50 dark:bg-amber-900/10 rounded-2xl border border-amber-100 dark:border-amber-900/30">
            <div className="flex items-center gap-3">
              <div
                className={`p-2.5 rounded-xl ${
                  soundsEnabled
                    ? "bg-amber-500 text-white"
                    : "bg-slate-300 dark:bg-slate-700 text-slate-500"
                }`}
              >
                {soundsEnabled ? <Volume2 size={20} /> : <VolumeX size={20} />}
              </div>
              <div>
                <span className="font-bold text-slate-800 dark:text-white block text-sm">
                  تفعيل الأصوات
                </span>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  تشغيل المؤثرات الصوتية العامة
                </p>
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={soundsEnabled}
              aria-label="تفعيل الأصوات"
              onClick={() => {
                const newValue = !soundsEnabled;
                const next = applySoundUpdates({ enableSounds: newValue });
                if (newValue) {
                  playSuccess(next);
                  hapticImpactLight(next);
                }
              }}
              className={`relative w-12 h-7 rounded-full transition-colors duration-300 ${
                soundsEnabled
                  ? "bg-amber-500"
                  : "bg-slate-300 dark:bg-slate-700"
              }`}
            >
              <span
                className={`absolute top-1 left-1 bg-white w-5 h-5 rounded-full shadow-sm transition-transform duration-300 ${
                  soundsEnabled ? "translate-x-5" : "translate-x-0"
                }`}
              />
            </button>
          </div>

          {soundsEnabled && (
            <div className="space-y-6 animate-slide-down">
              {/* Volume Slider */}
              <div className="bg-slate-50 dark:bg-slate-900 p-4 rounded-2xl border border-slate-200 dark:border-slate-800">
                <div className="flex justify-between items-center mb-3">
                  <label
                    htmlFor="sound-volume-slider"
                    className="text-xs font-bold text-slate-500 dark:text-slate-400"
                  >
                    مستوى الصوت العام
                  </label>
                  <span className="text-xs font-black text-amber-600 dark:text-amber-400 tabular-nums">
                    {Math.round(currentVolume * 100)}%
                  </span>
                </div>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    aria-label="خفض الصوت"
                    onClick={() => {
                      const val = Math.max(0, +(currentVolume - 0.1).toFixed(2));
                      const next = applySoundUpdates({ soundVolume: val });
                      if (val > 0) playClick(next);
                    }}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-amber-500 transition"
                  >
                    {currentVolume === 0 ? (
                      <VolumeX size={16} />
                    ) : (
                      <Volume1 size={16} />
                    )}
                  </button>
                  <input
                    id="sound-volume-slider"
                    type="range"
                    min="0"
                    max="1"
                    step="0.05"
                    value={currentVolume}
                    onChange={(e) => {
                      const val = parseFloat(e.target.value);
                      applySoundUpdates({ soundVolume: val });
                    }}
                    onMouseUp={() => playSuccess(formDataRef.current)}
                    onTouchEnd={() => playSuccess(formDataRef.current)}
                    onKeyUp={() => playSuccess(formDataRef.current)}
                    className="w-full h-2 bg-slate-200 dark:bg-slate-700 rounded-lg appearance-none cursor-pointer accent-amber-500 hover:accent-amber-600"
                  />
                  <button
                    type="button"
                    aria-label="رفع الصوت"
                    onClick={() => {
                      const val = Math.min(1, +(currentVolume + 0.1).toFixed(2));
                      const next = applySoundUpdates({ soundVolume: val });
                      playSuccess(next);
                    }}
                    className="p-1.5 rounded-lg text-amber-500 hover:text-amber-600 transition"
                  >
                    <Volume2 size={16} />
                  </button>
                </div>
              </div>

              {/* Sound Themes */}
              <div>
                <label className="text-xs font-bold text-slate-500 dark:text-slate-400 mb-3 block uppercase tracking-wider">
                  نمط الأصوات (Theme)
                </label>
                <div className="grid grid-cols-3 gap-3">
                  {SOUND_THEMES.map((theme) => {
                    const active = currentTheme === theme.id;
                    const IconComp = theme.icon;
                    return (
                      <button
                        type="button"
                        key={theme.id}
                        onClick={() => {
                          const next = applySoundUpdates({ soundTheme: theme.id });
                          hapticImpactLight(next);
                          playSuccess(next);
                        }}
                        className={`p-3 rounded-xl border-2 flex flex-col items-center gap-2 transition-all ${
                          active
                            ? "border-amber-500 bg-amber-50 dark:bg-amber-900/20 text-amber-600 dark:text-amber-400"
                            : "border-slate-200 dark:border-slate-700 text-slate-500 hover:bg-slate-50 dark:hover:bg-slate-800"
                        }`}
                      >
                        <IconComp size={24} />
                        <div className="text-center">
                          <span className="block text-sm font-bold">
                            {theme.label}
                          </span>
                          <span className="text-[10px] opacity-75">
                            {theme.desc}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
                <p className="text-[10px] text-slate-400 mt-2 text-center">
                  اضغط على النمط لتجربته وتطبيقه فوراً
                </p>
              </div>

              {/* Granular Sound Toggles */}
              <div className="bg-slate-50 dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800">
                <div className="flex justify-between items-center p-4">
                  <div className="flex items-center gap-3">
                    <MousePointerClick size={18} className="text-slate-400 shrink-0" />
                    <div>
                      <span className="text-sm font-bold text-slate-700 dark:text-slate-200 block">
                        أصوات النقر والتفاعل
                      </span>
                      <span className="text-[11px] text-slate-400">
                        صوت خفيف عند الضغط على الأزرار والتبويبات
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={clickSoundsEnabled}
                    aria-label="أصوات النقر والتفاعل"
                    onClick={() => {
                      const newVal = !clickSoundsEnabled;
                      const next = applySoundUpdates({ enableClickSounds: newVal });
                      if (newVal) playClick(next);
                    }}
                    className={`relative w-10 h-6 rounded-full transition-colors shrink-0 ${
                      clickSoundsEnabled
                        ? "bg-amber-500"
                        : "bg-slate-300 dark:bg-slate-700"
                    }`}
                  >
                    <span
                      className={`absolute top-1 left-1 bg-white w-4 h-4 rounded-full shadow-sm transition-transform ${
                        clickSoundsEnabled ? "translate-x-4" : "translate-x-0"
                      }`}
                    />
                  </button>
                </div>

                <div className="flex justify-between items-center p-4">
                  <div className="flex items-center gap-3">
                    <AlertOctagon size={18} className="text-slate-400 shrink-0" />
                    <div>
                      <span className="text-sm font-bold text-slate-700 dark:text-slate-200 block">
                        أصوات التنبيهات والأخطاء
                      </span>
                      <span className="text-[11px] text-slate-400">
                        نغمة الإشعارات والنجاح والتنبيهات الهامة
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={notificationSoundsEnabled}
                    aria-label="أصوات التنبيهات والأخطاء"
                    onClick={() => {
                      const newVal = !notificationSoundsEnabled;
                      const next = applySoundUpdates({
                        enableNotificationSounds: newVal,
                      });
                      if (newVal) playNotification(next, true);
                    }}
                    className={`relative w-10 h-6 rounded-full transition-colors shrink-0 ${
                      notificationSoundsEnabled
                        ? "bg-amber-500"
                        : "bg-slate-300 dark:bg-slate-700"
                    }`}
                  >
                    <span
                      className={`absolute top-1 left-1 bg-white w-4 h-4 rounded-full shadow-sm transition-transform ${
                        notificationSoundsEnabled ? "translate-x-4" : "translate-x-0"
                      }`}
                    />
                  </button>
                </div>

                <div className="flex justify-between items-center p-4">
                  <div className="flex items-center gap-3">
                    <Printer size={18} className="text-slate-400 shrink-0" />
                    <div>
                      <span className="text-sm font-bold text-slate-700 dark:text-slate-200 block">
                        نغمة نجاح الطباعة
                      </span>
                      <span className="text-[11px] text-slate-400">
                        تشغيل صوت تأكيد بعد إتمام طباعة الفواتير والباركود
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={printSoundEnabled}
                    aria-label="نغمة نجاح الطباعة"
                    onClick={() => {
                      const newVal = !printSoundEnabled;
                      const next = applySoundUpdates({ soundOnPrintSuccess: newVal });
                      if (newVal) playSuccess(next);
                    }}
                    className={`relative w-10 h-6 rounded-full transition-colors shrink-0 ${
                      printSoundEnabled
                        ? "bg-amber-500"
                        : "bg-slate-300 dark:bg-slate-700"
                    }`}
                  >
                    <span
                      className={`absolute top-1 left-1 bg-white w-4 h-4 rounded-full shadow-sm transition-transform ${
                        printSoundEnabled ? "translate-x-4" : "translate-x-0"
                      }`}
                    />
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Haptic Feedback (Native Mobile + Mobile Web Vibration API) */}
          {showHapticsSection && (
            <div className="flex flex-col gap-4 bg-rose-50 dark:bg-rose-900/10 rounded-2xl border border-rose-100 dark:border-rose-900/30 p-4">
              <div className="flex justify-between items-center">
                <div className="flex items-center gap-3">
                  <div
                    className={`p-2.5 rounded-xl ${
                      hapticsEnabled
                        ? "bg-rose-500 text-white"
                        : "bg-slate-300 dark:bg-slate-700 text-slate-500"
                    }`}
                  >
                    <Smartphone size={20} />
                  </div>
                  <div>
                    <span className="font-bold text-slate-800 dark:text-white block text-sm">
                      اهتزاز (Haptics)
                    </span>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      تفاعل باللمس عند الضغط والتنبيهات
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={hapticsEnabled}
                  aria-label="تفعيل الاهتزاز"
                  onClick={() => {
                    const newValue = !hapticsEnabled;
                    const next = applySoundUpdates({ enableHaptics: newValue });
                    if (newValue) hapticImpactMedium(next);
                  }}
                  className={`relative w-12 h-7 rounded-full transition-colors duration-300 ${
                    hapticsEnabled
                      ? "bg-rose-500"
                      : "bg-slate-300 dark:bg-slate-700"
                  }`}
                >
                  <span
                    className={`absolute top-1 left-1 bg-white w-5 h-5 rounded-full shadow-sm transition-transform duration-300 ${
                      hapticsEnabled ? "translate-x-5" : "translate-x-0"
                    }`}
                  />
                </button>
              </div>

              {hapticsEnabled && (
                <div className="animate-slide-down pt-2 border-t border-rose-100 dark:border-rose-900/30">
                  <label className="text-[10px] font-bold text-slate-500 dark:text-slate-400 mb-2 block uppercase tracking-wider">
                    قوة الاهتزاز
                  </label>
                  <div className="flex gap-2">
                    {HAPTIC_LEVELS.map((level) => {
                      const LevelIcon = level.icon;
                      return (
                        <button
                          type="button"
                          key={level.id}
                          onClick={() => {
                            const next = applySoundUpdates({
                              hapticIntensity: level.id,
                            });
                            hapticImpact(level.impact, next);
                          }}
                          className={`flex-1 py-2 rounded-lg text-xs font-bold flex flex-col items-center gap-1 transition ${
                            currentHapticIntensity === level.id
                              ? "bg-white dark:bg-slate-800 text-rose-600 dark:text-rose-400 shadow-sm border border-rose-200 dark:border-rose-800"
                              : "text-slate-500 hover:bg-white/50 dark:hover:bg-slate-800/40"
                          }`}
                        >
                          <LevelIcon size={16} />
                          <span>{level.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Effects Test Grid */}
          <div>
            <label className="text-xs font-bold text-slate-400 mb-3 block uppercase tracking-wider">
              تجربة التأثيرات
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              <button
                type="button"
                onClick={() => {
                  const latest = formDataRef.current;
                  playSuccess(latest);
                  hapticNotificationSuccess(latest);
                }}
                className="py-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 rounded-xl text-xs font-bold hover:border-amber-500 hover:text-amber-600 dark:hover:text-amber-400 transition shadow-sm active:scale-95 flex flex-col items-center gap-1"
              >
                <CheckCircle2 size={18} />
                <span>نجاح</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  const latest = formDataRef.current;
                  playError(latest);
                  hapticNotificationError(latest);
                }}
                className="py-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 rounded-xl text-xs font-bold hover:border-red-500 hover:text-red-600 dark:hover:text-red-400 transition shadow-sm active:scale-95 flex flex-col items-center gap-1"
              >
                <AlertTriangle size={18} />
                <span>خطأ</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  const latest = formDataRef.current;
                  playClick(latest);
                  hapticImpact(undefined, latest);
                }}
                className="py-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 rounded-xl text-xs font-bold hover:border-amber-500 hover:text-amber-600 dark:hover:text-amber-400 transition shadow-sm active:scale-95 flex flex-col items-center gap-1"
              >
                <Volume1 size={18} />
                <span>نقر (Click)</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  const latest = formDataRef.current;
                  playNotification(latest, true);
                  hapticNotificationWarning(latest);
                }}
                className="py-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 rounded-xl text-xs font-bold hover:border-amber-500 hover:text-amber-600 dark:hover:text-amber-400 transition shadow-sm active:scale-95 flex flex-col items-center gap-1"
              >
                <BellRing size={18} />
                <span>تنبيه</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  const latest = formDataRef.current;
                  playConfirm(latest);
                  hapticImpactLight(latest);
                }}
                className="py-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 rounded-xl text-xs font-bold hover:border-emerald-500 hover:text-emerald-600 dark:hover:text-emerald-400 transition shadow-sm active:scale-95 flex flex-col items-center gap-1"
              >
                <Check size={18} />
                <span>تأكيد</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  const latest = formDataRef.current;
                  playScanSuccess(latest);
                  hapticNotificationSuccess(latest);
                }}
                className="py-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 rounded-xl text-xs font-bold hover:border-sky-500 hover:text-sky-600 dark:hover:text-sky-400 transition shadow-sm active:scale-95 flex flex-col items-center gap-1"
              >
                <ScanLine size={18} />
                <span>مسح باركود</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default SoundsSettingsTab;
