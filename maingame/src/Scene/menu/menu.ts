import type { Scene } from "../../SceneChanger/Scene.ts";
import { aquarium } from "../../Aquarium/Aquarium.ts";
import { computeActiveFishBuffs } from "../../Aquarium/fishEffects.ts";
import { formatFishEffects, renderFishCardHtml } from "../../cards/cardAssets.ts";
import { cards } from "../../cards/cards.ts";
import { getCoins } from "../../coin/coin.ts";
import type { Fish } from "../../fishData/class/fish.ts";
import { SuperFish } from "../../fishData/class/superFish.ts";
import { BUFF_LABELS, HABITAT_LABELS } from "../../fishData/fishLabels.ts";
import type { BuffType } from "../../fishData/type/buffType.ts";
import { PACK_IDS, PACK_RARITIES } from "../../SaveData/rewards.ts";
import {
    consumeUnopenedPacks,
    getTotalUnopenedPacks,
    getUnopenedPackCount,
    initSaveData,
    saveRewards,
    spendCoins,
} from "../../SaveDataManager/saveDataManager.ts";
import { AquariumRenderer } from "../aquarium/aquariumRenderer.ts";
import {
    getNoteSpeed,
    isSoundMuted,
    setNoteSpeed,
    setSoundMuted,
} from "../rhythmSelect/songs.ts";
import html from "./index.html?raw";
import "./style.css";

const SETTINGS_STORAGE_KEY = "rhythmFishing_settings_v1";
const SCORE_STORAGE_KEY = "rhythmFishing_highScores_v1";
const LEGACY_INVENTORY_STORAGE_KEY = "rhythmFishing_rewards_v1";
const DEFAULT_VOLUME = 80;

const BUFF_TYPES: readonly BuffType[] = [
    "coinAmount",
    "coinChance",
    "packChance",
    "rarePackChance",
    "habitatHp",
    "habitatDefense",
    "habitatRegeneration",
    "missCancel",
];

interface MenuSettings {
    masterVolume: number; // 0..100
}

let dispose: (() => void) | undefined;

function clampVolume(value: number): number {
    if (!Number.isFinite(value)) return DEFAULT_VOLUME;
    return Math.max(0, Math.min(100, Math.round(value)));
}

function loadSettings(): MenuSettings {
    try {
        const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
        if (raw) {
            const parsed = JSON.parse(raw) as Partial<MenuSettings>;
            if (typeof parsed.masterVolume === "number") {
                return { masterVolume: clampVolume(parsed.masterVolume) };
            }
        }
    } catch {
        // Ignore storage errors
    }
    return { masterVolume: DEFAULT_VOLUME };
}

function saveSettings(settings: MenuSettings): void {
    try {
        localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
    } catch {
        // Ignore storage quota errors
    }
}

export function getMasterVolume(): number {
    if (isSoundMuted()) return 0;
    return loadSettings().masterVolume / 100;
}

function getAllRegisteredFish(): Fish[] {
    const list: Fish[] = [];
    for (const pack of Object.values(cards)) {
        for (const fish of Object.values(pack ?? {})) {
            if (fish) list.push(fish);
        }
    }
    return list;
}

function countOwnedCards(): number {
    return getAllRegisteredFish().filter((fish) => fish.isOwned).length;
}

function resetAllSaveData(): void {
    initSaveData();

    const currentCoins = getCoins();
    if (currentCoins > 0) {
        spendCoins(currentCoins);
    }

    for (const packId of PACK_IDS) {
        for (const rarity of PACK_RARITIES) {
            const count = getUnopenedPackCount(packId, rarity);
            if (count > 0) {
                consumeUnopenedPacks(packId, rarity, count);
            }
        }
    }

    for (const [packId, pack] of Object.entries(cards)) {
        for (const [fishId, fish] of Object.entries(pack ?? {})) {
            if (!fish) continue;
            aquarium.remove({ packId, fishId });
            fish.level = 0;
            fish.hunger = 0;
            fish.isSick = false;
            if (fish instanceof SuperFish) {
                fish.playCount = 0;
                fish.restoreEvolution(false);
            }
        }
    }

    saveRewards();

    try {
        localStorage.removeItem(SCORE_STORAGE_KEY);
        localStorage.removeItem(LEGACY_INVENTORY_STORAGE_KEY);
    } catch {
        // Ignore storage errors
    }
}

export const menuScene: Scene = {
    enter(container: HTMLElement, changeScene): void {
        dispose?.();
        initSaveData();
        container.innerHTML = html;

        const coinsEl = container.querySelector<HTMLElement>("[data-menu-coins]")!;
        const packsEl = container.querySelector<HTMLElement>("[data-menu-packs]")!;
        const topPackBtn = container.querySelector<HTMLButtonElement>("[data-menu-top-pack]")!;
        const settingsBtn = container.querySelector<HTMLButtonElement>("[data-menu-settings]")!;
        const emptyTankEl = container.querySelector<HTMLElement>("[data-menu-empty-tank]")!;
        const emptyActionBtn = container.querySelector<HTMLButtonElement>("[data-menu-empty-action]")!;
        const navTankBadge = container.querySelector<HTMLElement>("[data-menu-nav-tank]")!;
        const encyCountBadge = container.querySelector<HTMLElement>("[data-menu-ency-count]")!;
        const canvas = container.querySelector<HTMLCanvasElement>("[data-menu-aquarium-canvas]")!;

        const encyclopediaBtn = container.querySelector<HTMLButtonElement>("[data-menu-open-encyclopedia]")!;

        const settingsModal = container.querySelector<HTMLElement>("[data-menu-settings-modal]")!;
        const settingsCloseBtn = container.querySelector<HTMLButtonElement>("[data-menu-settings-close]")!;
        const settingsMuteBtn = container.querySelector<HTMLButtonElement>("[data-menu-settings-mute]")!;
        const volumeSlider = container.querySelector<HTMLInputElement>("[data-menu-volume-slider]")!;
        const volumeLabel = container.querySelector<HTMLElement>("[data-menu-volume-label]")!;
        const volumeTestBtn = container.querySelector<HTMLButtonElement>("[data-menu-volume-test]")!;
        const speedDownBtn = container.querySelector<HTMLButtonElement>("[data-menu-speed-down]")!;
        const speedUpBtn = container.querySelector<HTMLButtonElement>("[data-menu-speed-up]")!;
        const speedValueEl = container.querySelector<HTMLElement>("[data-menu-speed-value]")!;
        const dataSummaryEl = container.querySelector<HTMLElement>("[data-menu-data-summary]")!;
        const deleteInitialBox = container.querySelector<HTMLElement>("[data-menu-delete-initial]")!;
        const deleteRequestBtn = container.querySelector<HTMLButtonElement>("[data-menu-delete-request]")!;
        const deleteConfirmBox = container.querySelector<HTMLElement>("[data-menu-delete-confirm]")!;
        const deleteCancelBtn = container.querySelector<HTMLButtonElement>("[data-menu-delete-cancel]")!;
        const deleteExecuteBtn = container.querySelector<HTMLButtonElement>("[data-menu-delete-execute]")!;
        const settingsStatusEl = container.querySelector<HTMLElement>("[data-menu-settings-status]")!;

        const infoModal = container.querySelector<HTMLElement>("[data-menu-info-modal]")!;
        const infoTitleEl = container.querySelector<HTMLElement>("[data-menu-info-title]")!;
        const infoBodyEl = container.querySelector<HTMLElement>("[data-menu-info-body]")!;
        const infoCloseBtn = container.querySelector<HTMLButtonElement>("[data-menu-info-close]")!;

        const events = new AbortController();
        const { signal } = events;

        const context = canvas.getContext("2d");
        const renderer = context ? new AquariumRenderer(context) : undefined;
        let previewAudioCtx: AudioContext | null = null;
        let lastInfoTrigger: HTMLElement | null = null;

        dispose = () => {
            events.abort();
            renderer?.stop();
            if (previewAudioCtx) {
                void previewAudioCtx.close().catch(() => {});
                previewAudioCtx = null;
            }
        };

        const storedSettings = loadSettings();
        let masterVolume = isSoundMuted() ? 0 : storedSettings.masterVolume;
        let lastNonZeroVolume = storedSettings.masterVolume > 0 ? storedSettings.masterVolume : DEFAULT_VOLUME;

        const playTestTone = (volumePercent: number): void => {
            if (volumePercent <= 0) return;
            const AudioCtx =
                window.AudioContext ||
                (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
            if (!AudioCtx) return;

            if (!previewAudioCtx) {
                previewAudioCtx = new AudioCtx();
            }
            if (previewAudioCtx.state === "suspended") {
                void previewAudioCtx.resume();
            }

            const now = previewAudioCtx.currentTime;
            const gainScale = (volumePercent / 100) * 0.28;
            const notes = [587.33, 880];

            notes.forEach((freq, idx) => {
                if (!previewAudioCtx) return;
                const osc = previewAudioCtx.createOscillator();
                const gain = previewAudioCtx.createGain();
                const start = now + idx * 0.08;
                osc.type = "triangle";
                osc.frequency.setValueAtTime(freq, start);
                gain.gain.setValueAtTime(0.0001, start);
                gain.gain.exponentialRampToValueAtTime(Math.max(0.001, gainScale), start + 0.015);
                gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.22);
                osc.connect(gain);
                gain.connect(previewAudioCtx.destination);
                osc.start(start);
                osc.stop(start + 0.24);
            });
        };

        const renderHeaderStats = (): void => {
            const totalCoins = getCoins();
            const totalPacks = getTotalUnopenedPacks();
            const ownedCount = countOwnedCards();
            const stockedCount = aquarium.getFish().length;
            coinsEl.textContent = totalCoins.toLocaleString("ja-JP");
            packsEl.textContent = totalPacks.toLocaleString("ja-JP");
            encyCountBadge.textContent = `${ownedCount}/5!`;
            dataSummaryEl.textContent =
                `コイン: ${totalCoins.toLocaleString("ja-JP")} ! / ` +
                `未開封パック: ${totalPacks.toLocaleString("ja-JP")} / ` +
                `所持カード: ${ownedCount} 枚 / ` +
                `飼育中: ${stockedCount} 匹`;
        };

        const syncVolumeUi = (): void => {
            const muted = isSoundMuted() || masterVolume === 0;
            const displayVolume = muted ? 0 : masterVolume;
            const icon = muted ? "🔇" : displayVolume < 45 ? "🔉" : "🔊";

            settingsMuteBtn.textContent = icon;
            settingsMuteBtn.setAttribute("aria-pressed", String(muted));

            volumeSlider.value = String(displayVolume);
            volumeSlider.style.setProperty("--vol", `${displayVolume}%`);
            volumeLabel.textContent = muted ? "ミュート (0%)" : `${displayVolume}%`;
        };

        const applyVolume = (nextVolume: number): void => {
            const clamped = clampVolume(nextVolume);
            masterVolume = clamped;
            if (clamped > 0) {
                lastNonZeroVolume = clamped;
                setSoundMuted(false);
            } else {
                setSoundMuted(true);
            }
            saveSettings({ masterVolume: clamped });
            syncVolumeUi();
        };

        const toggleMute = (): void => {
            const currentlyMuted = isSoundMuted() || masterVolume === 0;
            if (currentlyMuted) {
                applyVolume(lastNonZeroVolume > 0 ? lastNonZeroVolume : DEFAULT_VOLUME);
            } else {
                lastNonZeroVolume = masterVolume > 0 ? masterVolume : DEFAULT_VOLUME;
                setSoundMuted(true);
                syncVolumeUi();
            }
        };

        const syncSpeedUi = (): void => {
            speedValueEl.textContent = `${getNoteSpeed().toFixed(1)}x`;
        };

        const resetDeleteConfirmation = (): void => {
            deleteInitialBox.hidden = false;
            deleteConfirmBox.hidden = true;
        };

        const openSettings = (): void => {
            infoModal.hidden = true;
            renderHeaderStats();
            syncVolumeUi();
            syncSpeedUi();
            resetDeleteConfirmation();
            settingsStatusEl.textContent = "";
            settingsModal.hidden = false;
            settingsCloseBtn.focus();
        };

        const closeSettings = (): void => {
            if (settingsModal.hidden) return;
            settingsModal.hidden = true;
            resetDeleteConfirmation();
            settingsBtn.focus();
        };

        const openInfoModal = (title: string, trigger: HTMLElement | null, buildContent: (body: HTMLElement) => void): void => {
            settingsModal.hidden = true;
            lastInfoTrigger = trigger;
            infoTitleEl.textContent = title;
            infoBodyEl.replaceChildren();
            buildContent(infoBodyEl);
            infoModal.hidden = false;
            infoCloseBtn.focus();
        };

        const closeInfoModal = (): void => {
            if (infoModal.hidden) return;
            infoModal.hidden = true;
            lastInfoTrigger?.focus();
            lastInfoTrigger = null;
        };

        const openFishDetail = (fish: Fish, trigger: HTMLElement | null): void => {
            openInfoModal(fish.name, trigger, (body) => {
                const detail = document.createElement("div");
                detail.className = "menu-fish-detail";

                const cardWrap = document.createElement("div");
                cardWrap.innerHTML = renderFishCardHtml(fish, "menu-detail-card");

                const info = document.createElement("div");
                info.className = "menu-fish-detail-info";

                const dl = document.createElement("dl");
                dl.className = "menu-detail-dl";

                const addRow = (label: string, value: string): void => {
                    const row = document.createElement("div");
                    const dt = document.createElement("dt");
                    const dd = document.createElement("dd");
                    dt.textContent = label;
                    dd.textContent = value;
                    row.append(dt, dd);
                    dl.append(row);
                };

                addRow("レアリティ", fish.currentRarity);
                addRow("レベル", `Lv.${fish.level}`);
                addRow("生息環境", HABITAT_LABELS[fish.habitat]);
                addRow("飼育状態", aquarium.getFish().includes(fish) ? "飼育中" : "未配置");
                addRow("効果", formatFishEffects(fish) || "なし");

                if (fish instanceof SuperFish) {
                    const { requiredLevel, requiredPlayCount } = fish.evolution;
                    const evolutionText = fish.isEvolved
                        ? "!R 進化済み"
                        : fish.canEvolve
                            ? "進化可能！（アクアリウムで進化）"
                            : `Lv.${fish.level}/${requiredLevel} ・ 音ゲー ${fish.playCount}/${requiredPlayCount}回`;
                    addRow("進化条件", evolutionText);
                }

                info.append(dl);
                detail.append(cardWrap, info);
                body.append(detail);
            });
        };

        const buildEncyclopedia = (body: HTMLElement): void => {
            const allFish = getAllRegisteredFish();
            const ownedCount = allFish.filter((fish) => fish.isOwned).length;
            const activeBuffs = computeActiveFishBuffs();

            const lead = document.createElement("p");
            lead.className = "menu-info-lead";
            lead.textContent = `発見済みカード: ${ownedCount} / 5! (全120種予定・現在登録 ${allFish.length}種)`;
            body.append(lead);

            const buffPills = document.createElement("div");
            buffPills.className = "menu-buff-summary-list";
            for (const type of BUFF_TYPES) {
                const value = activeBuffs[type];
                if (Math.abs(value) <= 1e-9) continue;
                const pill = document.createElement("span");
                pill.className = value < 0 ? "menu-buff-pill menu-buff-pill--negative" : "menu-buff-pill";
                const formatted = Math.round(value * 100) / 100;
                pill.textContent = `水槽バフ: ${BUFF_LABELS[type]} ${formatted >= 0 ? `+${formatted}` : formatted}`;
                buffPills.append(pill);
            }
            if (buffPills.childElementCount > 0) {
                body.append(buffPills);
            }

            const grid = document.createElement("div");
            grid.className = "menu-ency-grid";

            for (const fish of allFish) {
                if (fish.isOwned) {
                    const slot = document.createElement("button");
                    slot.type = "button";
                    slot.className = "menu-ency-slot menu-ency-slot--owned";
                    slot.innerHTML = renderFishCardHtml(fish, "menu-ency-card");
                    const meta = document.createElement("span");
                    meta.className = "menu-ency-meta";
                    meta.textContent =
                        fish instanceof SuperFish && fish.canEvolve
                            ? `Lv.${fish.level} ・ 進化可能!`
                            : `Lv.${fish.level} ・ ${fish.currentRarity}`;
                    slot.append(meta);
                    slot.addEventListener("click", () => openFishDetail(fish, encyclopediaBtn), { signal });
                    grid.append(slot);
                } else {
                    const slot = document.createElement("div");
                    slot.className = "menu-ency-slot";

                    const locked = document.createElement("div");
                    locked.className = "menu-ency-locked";
                    locked.textContent = "？";

                    const rarity = document.createElement("span");
                    rarity.className = "menu-ency-locked-rarity";
                    rarity.textContent = `${HABITAT_LABELS[fish.habitat]} ・ ${fish.rarity}`;
                    locked.append(rarity);

                    const meta = document.createElement("span");
                    meta.className = "menu-ency-meta";
                    meta.textContent = "未所持";

                    slot.append(locked, meta);
                    grid.append(slot);
                }
            }

            body.append(grid);
        };

        const renderAquariumPreview = (): void => {
            const fishInTank = aquarium.getFish();
            navTankBadge.textContent = `${fishInTank.length}/${aquarium.capacity}`;
            emptyTankEl.hidden = fishInTank.length > 0;
            renderer?.setFish(fishInTank);
        };

        canvas.addEventListener(
            "pointermove",
            (event) => {
                if (!renderer) return;
                const bounds = canvas.getBoundingClientRect();
                const hovered = renderer.getFishAt(event.clientX - bounds.left, event.clientY - bounds.top);
                canvas.classList.toggle("is-fish-hover", hovered !== undefined);
            },
            { signal },
        );

        canvas.addEventListener(
            "click",
            (event) => {
                if (!renderer) return;
                const bounds = canvas.getBoundingClientRect();
                const fish = renderer.getFishAt(event.clientX - bounds.left, event.clientY - bounds.top);
                if (fish) openFishDetail(fish, null);
            },
            { signal },
        );

        settingsBtn.addEventListener("click", openSettings, { signal });
        settingsCloseBtn.addEventListener("click", closeSettings, { signal });
        settingsMuteBtn.addEventListener("click", toggleMute, { signal });

        settingsModal.addEventListener(
            "click",
            (event) => {
                if (event.target === settingsModal) closeSettings();
            },
            { signal },
        );

        infoCloseBtn.addEventListener("click", closeInfoModal, { signal });
        infoModal.addEventListener(
            "click",
            (event) => {
                if (event.target === infoModal) closeInfoModal();
            },
            { signal },
        );

        window.addEventListener(
            "keydown",
            (event) => {
                if (event.key !== "Escape") return;
                if (!settingsModal.hidden) closeSettings();
                if (!infoModal.hidden) closeInfoModal();
            },
            { signal },
        );

        encyclopediaBtn.addEventListener(
            "click",
            () => openInfoModal("図鑑", encyclopediaBtn, buildEncyclopedia),
            { signal },
        );

        volumeSlider.addEventListener(
            "input",
            () => {
                applyVolume(Number(volumeSlider.value));
            },
            { signal },
        );

        volumeSlider.addEventListener(
            "change",
            () => {
                playTestTone(isSoundMuted() ? 0 : masterVolume);
            },
            { signal },
        );

        volumeTestBtn.addEventListener(
            "click",
            () => {
                const activeVolume = isSoundMuted() ? 0 : masterVolume;
                if (activeVolume === 0) {
                    settingsStatusEl.textContent = "ミュート中です。音量を上げるとテスト音が再生されます。";
                    return;
                }
                settingsStatusEl.textContent = "";
                playTestTone(activeVolume);
            },
            { signal },
        );

        speedDownBtn.addEventListener(
            "click",
            () => {
                setNoteSpeed(getNoteSpeed() - 0.1);
                syncSpeedUi();
            },
            { signal },
        );

        speedUpBtn.addEventListener(
            "click",
            () => {
                setNoteSpeed(getNoteSpeed() + 0.1);
                syncSpeedUi();
            },
            { signal },
        );

        deleteRequestBtn.addEventListener(
            "click",
            () => {
                deleteInitialBox.hidden = true;
                deleteConfirmBox.hidden = false;
                settingsStatusEl.textContent = "";
            },
            { signal },
        );

        deleteCancelBtn.addEventListener(
            "click",
            () => {
                resetDeleteConfirmation();
            },
            { signal },
        );

        deleteExecuteBtn.addEventListener(
            "click",
            () => {
                resetAllSaveData();
                renderHeaderStats();
                renderAquariumPreview();
                resetDeleteConfirmation();
                settingsStatusEl.textContent = "セーブデータを初期化しました。";
            },
            { signal },
        );

        container.querySelector("#GoTitle")?.addEventListener(
            "click",
            () => changeScene("titleScene"),
            { signal },
        );

        container.querySelector("#GoAquarium")?.addEventListener(
            "click",
            () => changeScene("aquariumScene"),
            { signal },
        );

        emptyActionBtn.addEventListener(
            "click",
            () => changeScene("aquariumScene"),
            { signal },
        );

        container.querySelector("#GoRhythmSelect")?.addEventListener(
            "click",
            () => changeScene("rhythmSelectScene"),
            { signal },
        );

        container.querySelector("#GoPack")?.addEventListener(
            "click",
            () => changeScene("packScene"),
            { signal },
        );

        topPackBtn.addEventListener(
            "click",
            () => changeScene("packScene"),
            { signal },
        );

        renderHeaderStats();
        syncVolumeUi();
        syncSpeedUi();
        renderAquariumPreview();
    },

    exit(): void {
        dispose?.();
        dispose = undefined;
    },
};
