(function () {
    'use strict';

    const initInterval = setInterval(() => {
        const originalSelect = document.querySelector('#themes');
        const updateButton = document.querySelector('#ui-preset-update-button');
        const saveAsButton = document.querySelector('#ui-preset-save-button');

        if (originalSelect && updateButton && saveAsButton && window.SillyTavern?.getContext && !document.querySelector('#theme-manager-panel')) {
            console.log("美化批量管理器（懒人三改） v1.0.1: 初始化...");
            clearInterval(initInterval);

            try {
                const { getRequestHeaders, showLoader, hideLoader, callGenericPopup, extensionSettings, saveSettingsDebounced, powerUserSettings, POPUP_TYPE } = SillyTavern.getContext();
                const FAVORITES_KEY = 'themeManager_favorites';
                const COLLAPSE_KEY = 'themeManager_collapsed';
                const CATEGORY_ORDER_KEY = 'themeManager_categoryOrder';
                const COLLAPSED_FOLDERS_KEY = 'themeManager_collapsedFolders';
                const RANDOM_CATEGORY_KEY = 'themeManager_randomCategory';
                const DAY_NIGHT_PROFILES_KEY = 'themeManager_dayNightProfiles';
                const ACTIVE_DAY_NIGHT_PROFILE_KEY = 'themeManager_activeDayNightProfile';
                const THEME_BACKGROUND_BINDINGS_KEY = 'themeManager_backgroundBindings';
                const CHARACTER_THEME_BINDINGS_KEY = 'themeManager_characterThemeBindings';
                const THEME_VIEW_MODE_KEY = 'themeManager_viewMode';
                const THEME_GALLERY_FILTER_KEY = 'themeManager_galleryFilter';
                const THEME_GALLERY_PAGE_SIZE_KEY = 'themeManager_galleryPageSize';
                const AUTO_CAPTURE_PREVIEW_KEY = 'themeManager_autoCapturePreview';
                const THEME_GROUP_MODE_KEY = 'themeManager_groupMode';
                const THEME_COLOR_GRANULARITY_KEY = 'themeManager_colorGranularity';
                const THEME_GALLERY_COLOR_FILTER_KEY = 'themeManager_galleryColorFilter';
                const OPAQUE_PANELS_KEY = 'themeManager_opaquePanels';
                const THEME_COLOR_CACHE_KEY = 'themeManager_themeColorsV1';
                const CHAT_FONT_LOCK_ENABLED_KEY = 'themeManager_chatFontLockEnabled';
                const CHAT_FONT_BASE_PX_KEY = 'themeManager_chatFontBasePx';
                const CHAT_FONT_AUTO_COMP_KEY = 'themeManager_chatFontAutoComp';
                const CHAT_FONT_LINE_HEIGHT_KEY = 'themeManager_chatFontLineHeight';
                const CHAT_FONT_THEME_OFFSETS_KEY = 'themeManager_chatFontThemeOffsets';
                const GALLERY_PAGE_SIZES = [4, 8, 12, 16, 24, 36];

                // 数据存储改为服务器端 settings.json（extension_settings），localStorage 仅作迁移来源与本地镜像
                const EXT_ID = 'theme-manager';
                if (!extensionSettings[EXT_ID]) extensionSettings[EXT_ID] = {};
                const serverStore = extensionSettings[EXT_ID];

                function loadJSON(key, fallback) {
                    if (Object.prototype.hasOwnProperty.call(serverStore, key)) {
                        return serverStore[key];
                    }
                    try {
                        const raw = localStorage.getItem(key);
                        if (raw !== null) {
                            const parsed = JSON.parse(raw);
                            serverStore[key] = parsed;
                            saveSettingsDebounced();
                            return parsed;
                        }
                    } catch (_err) { /* 忽略损坏的旧版本地数据 */ }
                    serverStore[key] = fallback;
                    return fallback;
                }

                function saveJSON(key, value) {
                    serverStore[key] = value;
                    localStorage.setItem(key, JSON.stringify(value));
                    saveSettingsDebounced();
                }

                function loadCollapseFlag() {
                    if (Object.prototype.hasOwnProperty.call(serverStore, COLLAPSE_KEY)) {
                        return !!serverStore[COLLAPSE_KEY];
                    }
                    const value = localStorage.getItem(COLLAPSE_KEY) !== 'false';
                    serverStore[COLLAPSE_KEY] = value;
                    saveSettingsDebounced();
                    return value;
                }

                function saveCollapseFlag(value) {
                    serverStore[COLLAPSE_KEY] = value;
                    localStorage.setItem(COLLAPSE_KEY, value ? 'true' : 'false');
                    saveSettingsDebounced();
                }

                let allParsedThemes = [];
                let gallerySortedCategories = [];
                let isReorderMode = false;
                let isBindingMode = false;
                let themeNameToBind = null;

                async function apiRequest(endpoint, method = 'POST', body = {}) {
                    try {
                        const headers = getRequestHeaders();
                        const options = { method, headers, body: JSON.stringify(body) };
                        const response = await fetch(`/api/${endpoint}`, options);
                        const responseText = await response.text();
                        if (!response.ok) {
                            throw new Error(responseText || `HTTP error! status: ${response.status}`);
                        }
                        if (responseText.trim().toUpperCase() === 'OK') return { status: 'OK' };
                        return responseText ? JSON.parse(responseText) : {};
                    } catch (error) {
                        console.error(`API request to /api/${endpoint} failed:`, error);
                        toastr.error(`API请求失败: ${error.message}`);
                        throw error;
                    }
                }

                async function getAllThemesFromAPI() { return (await apiRequest('settings/get', 'POST', {})).themes || []; }
                async function deleteTheme(themeName) { markRecentlyDeleted(recentlyDeletedThemes, themeName); await apiRequest('themes/delete', 'POST', { name: themeName }); }
                async function saveTheme(themeObject) { await apiRequest('themes/save', 'POST', themeObject); }

                const recentlyDeletedBgFiles = new Set();
                const recentlyDeletedThemes = new Set();
                function markRecentlyDeleted(setObj, key) {
                    if (!key) return;
                    setObj.add(key);
                    setTimeout(() => setObj.delete(key), 6000);
                }

                async function deleteBackground(bgFile) {
                    markRecentlyDeleted(recentlyDeletedBgFiles, bgFile);
                    const body = { bg: bgFile };
                    const headers = getRequestHeaders();
                    try {
                        const response = await fetch('/api/backgrounds/delete', {
                            method: 'POST',
                            headers: headers,
                            body: JSON.stringify(body)
                        });
                        if (!response.ok) {
                            const responseText = await response.text();
                            throw new Error(responseText || `HTTP error! status: ${response.status}`);
                        }
                    } catch (error) {
                        console.error(`删除背景 "${bgFile}" 时出错:`, error);
                        throw error;
                    }
                }

                // 批量删除完成后刷新原生背景抽屉，避免出现已删背景仍停留在列表中的情况。
                async function refreshNativeBackgrounds() {
                    if (typeof window.stRefreshBackgrounds === 'function') {
                        await window.stRefreshBackgrounds();
                    }
                }

                // ===================== 主题预览图（手动上传，本地 IndexedDB，不进 settings.json） =====================
                const PREVIEW_DB_NAME = 'ThemeManagerPreviewImages';
                const PREVIEW_STORE_NAME = 'previewImages';
                const PREVIEW_MAX_BYTES = 8 * 1024 * 1024;
                let previewDbPromise = null;
                // iOS Safari 只允许在用户点击事件的同步执行段内调用 input.click() 弹出选图窗口，
                // 一旦中间 await 过 IndexedDB 查询就会丢失"用户激活"状态导致选图窗口弹不出来。
                // 所以这里维护一份内存里的主题名集合，点击时同步判断有没有图，不用等异步查询。
                let themesWithPreviewImage = new Set();
                let galleryPreviewUrls = [];

                function revokeGalleryPreviewUrls() {
                    galleryPreviewUrls.forEach(url => URL.revokeObjectURL(url));
                    galleryPreviewUrls = [];
                }

                function openPreviewDB() {
                    if (previewDbPromise) return previewDbPromise;
                    previewDbPromise = new Promise((resolve, reject) => {
                        const request = indexedDB.open(PREVIEW_DB_NAME, 1);
                        request.onupgradeneeded = () => {
                            const db = request.result;
                            if (!db.objectStoreNames.contains(PREVIEW_STORE_NAME)) {
                                db.createObjectStore(PREVIEW_STORE_NAME);
                            }
                        };
                        request.onsuccess = () => resolve(request.result);
                        request.onerror = () => reject(request.error);
                    });
                    return previewDbPromise;
                }

                async function saveThemePreviewImage(themeName, blob) {
                    const db = await openPreviewDB();
                    await new Promise((resolve, reject) => {
                        const tx = db.transaction(PREVIEW_STORE_NAME, 'readwrite');
                        tx.objectStore(PREVIEW_STORE_NAME).put(blob, themeName);
                        tx.oncomplete = () => resolve();
                        tx.onerror = () => reject(tx.error);
                    });
                    themesWithPreviewImage.add(themeName);
                }

                async function getThemePreviewImage(themeName) {
                    const db = await openPreviewDB();
                    return new Promise((resolve, reject) => {
                        const tx = db.transaction(PREVIEW_STORE_NAME, 'readonly');
                        const request = tx.objectStore(PREVIEW_STORE_NAME).get(themeName);
                        request.onsuccess = () => resolve(request.result || null);
                        request.onerror = () => reject(request.error);
                    });
                }

                async function deleteThemePreviewImage(themeName) {
                    const db = await openPreviewDB();
                    await new Promise((resolve, reject) => {
                        const tx = db.transaction(PREVIEW_STORE_NAME, 'readwrite');
                        tx.objectStore(PREVIEW_STORE_NAME).delete(themeName);
                        tx.oncomplete = () => resolve();
                        tx.onerror = () => reject(tx.error);
                    });
                    themesWithPreviewImage.delete(themeName);
                }

                async function renameThemePreviewImage(oldName, newName) {
                    if (!oldName || !newName || oldName === newName) return;
                    const blob = await getThemePreviewImage(oldName);
                    if (!blob) return;
                    await saveThemePreviewImage(newName, blob);
                    await deleteThemePreviewImage(oldName);
                }

                async function refreshPreviewImageKeysCache() {
                    try {
                        const db = await openPreviewDB();
                        const keys = await new Promise((resolve, reject) => {
                            const tx = db.transaction(PREVIEW_STORE_NAME, 'readonly');
                            const request = tx.objectStore(PREVIEW_STORE_NAME).getAllKeys();
                            request.onsuccess = () => resolve(request.result);
                            request.onerror = () => reject(request.error);
                        });
                        themesWithPreviewImage = new Set(keys);
                    } catch (error) {
                        console.error('[Theme Manager] 刷新预览图索引缓存失败:', error);
                    }
                }

                // TavernShell 美化库从原生侧写入主题和预览图（直接写 IndexedDB），
                // 绕过了这里的 saveThemePreviewImage，themesWithPreviewImage 不会更新。
                // 暴露一个刷新入口让它导入完调一下，不用回酒馆手动刷新页面。
                let hasInitializedThemeList = false;
                let initThemeListPromise = null;

                window.__TAURITAVERN_THEME_MANAGER_REFRESH__ = async () => {
                    await refreshPreviewImageKeysCache();
                    await buildThemeUI();
                    hasInitializedThemeList = true;
                };

                // ===================== 三改新增：安全标签改名、全量绑定联动迁移、孤儿数据自愈、离线预览与静默抓拍 =====================
                const resolvedThemePaletteCache = new Map();
                let autoCaptureTimer = null;
                let isCapturingPreview = false;
                let activePreviewDialogUpdater = null;

                function escapeHtml(value) {
                    return String(value ?? '')
                        .replace(/&/g, '&amp;')
                        .replace(/</g, '&lt;')
                        .replace(/>/g, '&gt;')
                        .replace(/"/g, '&quot;')
                        .replace(/'/g, '&#39;');
                }

                function cssEscapeSafe(val) {
                    if (typeof CSS !== 'undefined' && typeof CSS.escape === 'function') {
                        return CSS.escape(String(val));
                    }
                    return String(val).replace(/(["\\])/g, '\\$1');
                }

                function stripThemeTagsBase(name) {
                    return String(name ?? '').replace(/\[.*?\]/g, ' ').replace(/\s+/g, ' ').trim();
                }

                function sanitizeTagText(tag) {
                    return String(tag ?? '').replace(/[\\/:*?"<>|\[\]]/g, '').trim();
                }

                function replaceTagInThemeName(themeName, oldTag, newTag) {
                    const targetOld = String(oldTag ?? '').trim();
                    const cleanNew = sanitizeTagText(newTag);
                    if (!targetOld || !cleanNew) return themeName;
                    const seenTags = new Set();
                    const replaced = String(themeName).replace(/\[\s*([^\]]*?)\s*\]/g, (full, inner) => {
                        const t = inner.trim();
                        if (!t) return '';
                        const finalTag = (t === targetOld) ? cleanNew : t;
                        if (seenTags.has(finalTag)) return '';
                        seenTags.add(finalTag);
                        return `[${finalTag}]`;
                    });
                    return replaced.replace(/\s{2,}/g, ' ').trim() || `[${cleanNew}]`;
                }

                function removeTagFromThemeName(themeName, tagToRemove) {
                    const target = String(tagToRemove ?? '').trim();
                    if (!target) return themeName;
                    const removed = String(themeName).replace(/\[\s*([^\]]*?)\s*\]/g, (full, inner) => {
                        return inner.trim() === target ? '' : full;
                    });
                    const cleaned = removed.replace(/\s{2,}/g, ' ').trim();
                    return cleaned || target;
                }

                function addTagToThemeName(themeName, tagToAdd) {
                    const cleanTag = sanitizeTagText(tagToAdd);
                    if (!cleanTag) return themeName;
                    const existingTags = [];
                    const tagRegex = /\[\s*([^\]]*?)\s*\]/g;
                    let m;
                    while ((m = tagRegex.exec(themeName)) !== null) {
                        if (m[1].trim()) existingTags.push(m[1].trim());
                    }
                    if (existingTags.includes(cleanTag)) {
                        return themeName;
                    }
                    return `[${cleanTag}] ${String(themeName).trim()}`.replace(/\s{2,}/g, ' ').trim();
                }

                async function compressImageBlob(sourceBlob, maxWidth = 480, maxHeight = 360, quality = 0.78) {
                    if (!sourceBlob) return null;
                    const tempUrl = URL.createObjectURL(sourceBlob);
                    try {
                        const img = await new Promise((resolve, reject) => {
                            const image = new Image();
                            image.onload = () => resolve(image);
                            image.onerror = reject;
                            image.src = tempUrl;
                        });
                        const srcW = img.naturalWidth || img.width || maxWidth;
                        const srcH = img.naturalHeight || img.height || maxHeight;
                        const ratio = Math.min(1, maxWidth / srcW, maxHeight / srcH);
                        const dstW = Math.max(1, Math.round(srcW * ratio));
                        const dstH = Math.max(1, Math.round(srcH * ratio));

                        const canvas = document.createElement('canvas');
                        canvas.width = dstW;
                        canvas.height = dstH;
                        const ctx = canvas.getContext('2d');
                        if (!ctx) return sourceBlob;
                        ctx.imageSmoothingEnabled = true;
                        ctx.imageSmoothingQuality = 'high';
                        ctx.drawImage(img, 0, 0, dstW, dstH);

                        let outBlob = await new Promise(resolve => canvas.toBlob(resolve, 'image/webp', quality));
                        if (!outBlob || outBlob.type === 'image/png') {
                            outBlob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', quality));
                        }
                        return outBlob || sourceBlob;
                    } catch (err) {
                        console.warn('[Theme Manager] 压缩预览图失败，回退原文件:', err);
                        return sourceBlob;
                    } finally {
                        URL.revokeObjectURL(tempUrl);
                    }
                }

                async function getPreviewStorageStats() {
                    const db = await openPreviewDB();
                    return new Promise((resolve, reject) => {
                        const tx = db.transaction(PREVIEW_STORE_NAME, 'readonly');
                        const store = tx.objectStore(PREVIEW_STORE_NAME);
                        let count = 0;
                        let totalBytes = 0;
                        const cursorReq = store.openCursor();
                        cursorReq.onsuccess = (e) => {
                            const cursor = e.target.result;
                            if (cursor) {
                                count++;
                                if (cursor.value && typeof cursor.value.size === 'number') {
                                    totalBytes += cursor.value.size;
                                }
                                cursor.continue();
                            } else {
                                resolve({ count, totalBytes });
                            }
                        };
                        cursorReq.onerror = () => reject(cursorReq.error);
                    });
                }

                async function clearAllPreviewImages() {
                    const db = await openPreviewDB();
                    await new Promise((resolve, reject) => {
                        const tx = db.transaction(PREVIEW_STORE_NAME, 'readwrite');
                        tx.objectStore(PREVIEW_STORE_NAME).clear();
                        tx.oncomplete = () => resolve();
                        tx.onerror = () => reject(tx.error);
                    });
                    themesWithPreviewImage.clear();
                }

                function blobToDataUrl(blob) {
                    return new Promise((resolve, reject) => {
                        const reader = new FileReader();
                        reader.onload = () => resolve(String(reader.result || ''));
                        reader.onerror = () => reject(reader.error);
                        reader.readAsDataURL(blob);
                    });
                }

                async function dataUrlToBlob(dataUrl) {
                    const res = await fetch(dataUrl);
                    return await res.blob();
                }

                async function exportPreviewImagesBackup() {
                    showLoader();
                    try {
                        const db = await openPreviewDB();
                        const entries = await new Promise((resolve, reject) => {
                            const tx = db.transaction(PREVIEW_STORE_NAME, 'readonly');
                            const store = tx.objectStore(PREVIEW_STORE_NAME);
                            const result = [];
                            const req = store.openCursor();
                            req.onsuccess = (e) => {
                                const cursor = e.target.result;
                                if (cursor) {
                                    result.push({ key: String(cursor.key), blob: cursor.value });
                                    cursor.continue();
                                } else {
                                    resolve(result);
                                }
                            };
                            req.onerror = () => reject(req.error);
                        });

                        if (entries.length === 0) {
                            toastr.info('当前还没有任何已保存的预览图。');
                            return;
                        }

                        const imagesMap = {};
                        for (const { key, blob } of entries) {
                            if (blob) {
                                imagesMap[key] = await blobToDataUrl(blob);
                            }
                        }

                        const payload = JSON.stringify({
                            version: 1,
                            exportedAt: new Date().toISOString(),
                            count: Object.keys(imagesMap).length,
                            images: imagesMap,
                        });
                        const outBlob = new Blob([payload], { type: 'application/json' });
                        const url = URL.createObjectURL(outBlob);
                        const a = document.createElement('a');
                        a.href = url;
                        a.download = 'theme_manager_previews.json';
                        document.body.appendChild(a);
                        a.click();
                        document.body.removeChild(a);
                        URL.revokeObjectURL(url);
                        toastr.success(`已导出 ${Object.keys(imagesMap).length} 张预览图备份！`);
                    } catch (err) {
                        console.error('[Theme Manager] 导出预览图备份失败:', err);
                        toastr.error(`导出预览图失败：${err.message}`);
                    } finally {
                        hideLoader();
                    }
                }

                async function importPreviewImagesBackup(file) {
                    if (!file) return;
                    showLoader();
                    try {
                        const text = await file.text();
                        const parsed = JSON.parse(text);
                        const imagesMap = parsed && typeof parsed.images === 'object' ? parsed.images : null;
                        if (!imagesMap) {
                            throw new Error('备份文件格式无效（缺少 images 字段）');
                        }
                        let imported = 0;
                        for (const [themeName, dataUrl] of Object.entries(imagesMap)) {
                            if (!themeName || typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/')) continue;
                            let blob = await dataUrlToBlob(dataUrl);
                            if (blob.size > 45 * 1024) {
                                blob = await compressImageBlob(blob, 480, 360, 0.78);
                            }
                            await saveThemePreviewImage(themeName, blob);
                            imported++;
                        }
                        await refreshPreviewImageKeysCache();
                        await buildThemeUI();
                        toastr.success(`成功导入 ${imported} 张主题预览图！`);
                    } catch (err) {
                        console.error('[Theme Manager] 导入预览图备份失败:', err);
                        toastr.error(`导入预览图备份失败：${err.message}`);
                    } finally {
                        hideLoader();
                    }
                }

                // ---------- 纯离线零流量配色解析与微缩仿真卡片 (Offline Scheme A) ----------
                function parseCssColorToRgba(input) {
                    if (!input || typeof input !== 'string') return null;
                    const s = input.trim();
                    let m = s.match(/^rgba?\(\s*([\d.]+)\s*[,\s]\s*([\d.]+)\s*[,\s]\s*([\d.]+)(?:\s*[,/]\s*([\d.%]+))?\s*\)$/i);
                    if (m) {
                        let a = 1;
                        if (m[4] !== undefined) {
                            a = m[4].endsWith('%') ? parseFloat(m[4]) / 100 : parseFloat(m[4]);
                        }
                        return {
                            r: Math.min(255, Math.max(0, Math.round(parseFloat(m[1])))),
                            g: Math.min(255, Math.max(0, Math.round(parseFloat(m[2])))),
                            b: Math.min(255, Math.max(0, Math.round(parseFloat(m[3])))),
                            a: Number.isFinite(a) ? Math.min(1, Math.max(0, a)) : 1,
                        };
                    }
                    m = s.match(/^#([0-9a-f]{3,8})$/i);
                    if (m) {
                        const hex = m[1];
                        if (hex.length === 3 || hex.length === 4) {
                            const r = parseInt(hex[0] + hex[0], 16);
                            const g = parseInt(hex[1] + hex[1], 16);
                            const b = parseInt(hex[2] + hex[2], 16);
                            const a = hex.length === 4 ? parseInt(hex[3] + hex[3], 16) / 255 : 1;
                            return { r, g, b, a };
                        }
                        if (hex.length === 6 || hex.length === 8) {
                            const r = parseInt(hex.slice(0, 2), 16);
                            const g = parseInt(hex.slice(2, 4), 16);
                            const b = parseInt(hex.slice(4, 6), 16);
                            const a = hex.length === 8 ? parseInt(hex.slice(6, 8), 16) / 255 : 1;
                            return { r, g, b, a };
                        }
                    }
                    return null;
                }

                function sanitizeOfflineCssColor(val, fallback) {
                    if (!val || typeof val !== 'string') return fallback;
                    const trimmed = val.trim();
                    if (!trimmed || /url\s*\(|expression\s*\(|javascript:|[<>"';{}]/i.test(trimmed)) return fallback;
                    return trimmed;
                }

                function findOfflineCssVarInCustomCss(customCss, varName) {
                    if (!customCss) return null;
                    const escapedVar = varName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
                    const regex = new RegExp(`${escapedVar}\\s*:\\s*([^;!\\n}]+)`, 'i');
                    const match = customCss.match(regex);
                    if (!match) return null;
                    const candidate = match[1].trim();
                    if (/url\s*\(|var\s*\(/i.test(candidate)) return null;
                    return sanitizeOfflineCssColor(candidate, null);
                }

                function findOfflineBodyBackdropInCustomCss(customCss) {
                    if (!customCss) return null;
                    // 仅匹配不含 url(...) 的纯色或渐变背景，保证 0 网络请求
                    const blockMatch = customCss.match(/(?:^|[}\n])\s*(?:body|html|#bg1|#sheld)\s*\{([^}]*)\}/i);
                    if (!blockMatch) return null;
                    const bodyRules = blockMatch[1];
                    const bgMatch = bodyRules.match(/background(?:-color|-image)?\s*:\s*([^;!\n]+)/i);
                    if (!bgMatch) return null;
                    const raw = bgMatch[1].trim();
                    if (!raw || /url\s*\(|var\s*\(|transparent|none|inherit|initial/i.test(raw)) return null;
                    if (/^(#[0-9a-f]{3,8}|rgba?\([^)]+\)|hsla?\([^)]+\)|(?:linear|radial)-gradient\([^;{}]+\))$/i.test(raw)) {
                        return raw;
                    }
                    return null;
                }

                // 提取主题 custom_css 中的本地背景图或短内联 data:image 背景（严格屏蔽 http/https 外链，确保 0 流量！）
                function findOfflineLocalBgInCustomCss(headCss) {
                    if (!headCss) return null;
                    const re = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^)'"]*))\s*\)/gi;
                    let m;
                    while ((m = re.exec(headCss)) !== null) {
                        const raw = (m[1] || m[2] || m[3] || '').trim();
                        if (!raw || /^https?:\/\//i.test(raw) || /^\/\//.test(raw)) continue;
                        if (/\.(woff2?|ttf|otf|eot)(\?|$)/i.test(raw)) continue;
                        if (raw.startsWith('data:image/')) {
                            if (raw.length <= 36 * 1024) return { primary: raw, fallback: '' };
                            continue;
                        }
                        if (/^(?:\/|\.\.\/|\.\/)?(?:backgrounds|img|User%20Avatars|User Avatars)\//i.test(raw)) {
                            const normalized = raw.startsWith('/') ? raw : `/${raw.replace(/^(?:\.\.\/|\.\/)+/, '')}`;
                            return { primary: normalized, fallback: '' };
                        }
                    }
                    return null;
                }

                // 获取本地绑定背景图的双通道地址（优先轻量缩略图，若酒馆未开缩略图则自动回退本地原图，均走 127.0.0.1 零流量！）
                function getLocalBoundBackgroundUrls(bgFile) {
                    if (!bgFile || typeof bgFile !== 'string') return null;
                    let targetBg = bgFile.trim();
                    if (!targetBg || /\.(mp4|webm|ogg|mov)$/i.test(targetBg)) return null;

                    if (typeof findBoundBackgroundElementWithAutoHeal === 'function') {
                        const healedEl = findBoundBackgroundElementWithAutoHeal(targetBg);
                        const domFile = healedEl?.getAttribute?.('bgfile');
                        if (domFile) targetBg = domFile;
                    }

                    const encoded = encodeURIComponent(targetBg);
                    const safePath = targetBg.split('/').map(seg => encodeURIComponent(seg)).join('/');
                    return {
                        primary: `/thumbnail?type=bg&file=${encoded}`,
                        fallback: `/backgrounds/${safePath}`,
                    };
                }

                // Backward-compatible single string helper for tests
                function getLocalBoundBackgroundThumbUrl(bgFile) {
                    const urls = getLocalBoundBackgroundUrls(bgFile);
                    return urls ? urls.primary : null;
                }

                function extractOfflinePalette(themeObj, boundBgFile) {
                    const customCss = typeof themeObj?.custom_css === 'string' ? themeObj.custom_css.slice(0, 3500) : '';
                    const mainText = findOfflineCssVarInCustomCss(customCss, '--SmartThemeBodyColor')
                        || sanitizeOfflineCssColor(themeObj?.main_text_color, 'rgba(226, 228, 236, 1)');
                    const emText = findOfflineCssVarInCustomCss(customCss, '--SmartThemeEmColor')
                        || sanitizeOfflineCssColor(themeObj?.italics_text_color, 'rgba(165, 174, 192, 1)');
                    const quoteText = findOfflineCssVarInCustomCss(customCss, '--SmartThemeQuoteColor')
                        || sanitizeOfflineCssColor(themeObj?.quote_text_color, 'rgba(110, 172, 248, 1)');
                    const blurTint = findOfflineCssVarInCustomCss(customCss, '--SmartThemeBlurTintColor')
                        || sanitizeOfflineCssColor(themeObj?.blur_tint_color, 'rgba(28, 30, 38, 0.82)');
                    const chatTint = findOfflineCssVarInCustomCss(customCss, '--SmartThemeChatTintColor')
                        || sanitizeOfflineCssColor(themeObj?.chat_tint_color, blurTint);
                    const botTint = findOfflineCssVarInCustomCss(customCss, '--SmartThemeBotMesBlurTintColor')
                        || sanitizeOfflineCssColor(themeObj?.bot_mes_blur_tint_color, 'rgba(48, 52, 66, 0.58)');
                    const userTint = findOfflineCssVarInCustomCss(customCss, '--SmartThemeUserMesBlurTintColor')
                        || sanitizeOfflineCssColor(themeObj?.user_mes_blur_tint_color, 'rgba(34, 38, 50, 0.62)');
                    const borderCol = findOfflineCssVarInCustomCss(customCss, '--SmartThemeBorderColor')
                        || sanitizeOfflineCssColor(themeObj?.border_color, 'rgba(140, 145, 160, 0.28)');

                    const textRgb = parseCssColorToRgba(mainText) || { r: 226, g: 228, b: 236, a: 1 };
                    const blurRgb = parseCssColorToRgba(blurTint) || { r: 28, g: 30, b: 38, a: 0.8 };
                    const quoteRgb = parseCssColorToRgba(quoteText) || { r: 110, g: 172, b: 248, a: 1 };
                    const textLum = 0.299 * textRgb.r + 0.587 * textRgb.g + 0.114 * textRgb.b;
                    const isLightTheme = textLum < 132;

                    const mixChannel = (base, tint, weight) => Math.round(base * (1 - weight) + tint * weight);
                    let baseBackdrop = findOfflineBodyBackdropInCustomCss(customCss);
                    if (!baseBackdrop) {
                        if (isLightTheme) {
                            const r1 = mixChannel(245, blurRgb.r, 0.32);
                            const g1 = mixChannel(243, blurRgb.g, 0.32);
                            const b1 = mixChannel(246, blurRgb.b, 0.32);
                            const r2 = mixChannel(234, quoteRgb.r, 0.16);
                            const g2 = mixChannel(232, quoteRgb.g, 0.16);
                            const b2 = mixChannel(238, quoteRgb.b, 0.16);
                            baseBackdrop = `linear-gradient(135deg, rgb(${r1}, ${g1}, ${b1}), rgb(${r2}, ${g2}, ${b2}))`;
                        } else {
                            const r1 = mixChannel(20, blurRgb.r, 0.42);
                            const g1 = mixChannel(22, blurRgb.g, 0.42);
                            const b1 = mixChannel(29, blurRgb.b, 0.42);
                            const r2 = mixChannel(15, quoteRgb.r, 0.18);
                            const g2 = mixChannel(17, quoteRgb.g, 0.18);
                            const b2 = mixChannel(24, quoteRgb.b, 0.18);
                            baseBackdrop = `linear-gradient(135deg, rgb(${r1}, ${g1}, ${b1}), rgb(${r2}, ${g2}, ${b2}))`;
                        }
                    }

                    const hasCustomCss = Boolean(customCss.trim());
                    const hasNetworkArt = /url\(\s*['"]?https?:\/\//i.test(customCss);
                    const radiusMatch = customCss.match(/border-radius\s*:\s*(\d{1,2})px/i);
                    const bubbleRadius = themeObj?.bubbleRadius || (radiusMatch ? `${Math.min(12, Math.max(2, Number(radiusMatch[1])))}px` : '4px');

                    const boundUrls = getLocalBoundBackgroundUrls(boundBgFile);
                    const cssLocalBg = !boundUrls ? (
                        themeObj?.localCssBg
                            ? { primary: themeObj.localCssBg, fallback: '' }
                            : findOfflineLocalBgInCustomCss(customCss)
                    ) : null;
                    const finalBgUrls = boundUrls || cssLocalBg;

                    return {
                        baseBackdrop,
                        mainText,
                        emText,
                        quoteText,
                        blurTint,
                        chatTint,
                        botTint,
                        userTint,
                        borderCol,
                        bubbleRadius,
                        hasCustomCss,
                        hasNetworkArt,
                        hasBoundBg: Boolean(boundUrls),
                        localBgThumb: finalBgUrls ? finalBgUrls.primary : null,
                        localBgFallback: finalBgUrls ? (finalBgUrls.fallback || '') : '',
                    };
                }

                const PALETTE_SUMMARY_STORAGE_KEY = 'themeManager_paletteSummariesV2';
                let persistedPaletteSummaries = (() => {
                    try {
                        const raw = localStorage.getItem(PALETTE_SUMMARY_STORAGE_KEY);
                        return raw ? JSON.parse(raw) : {};
                    } catch (_e) {
                        return {};
                    }
                })();
                let savePaletteSummariesTimer = null;
                let hasAttemptedAutoPaletteSync = false;
                let isSyncingOfflinePalettes = false;

                function queueSavePaletteSummaries() {
                    if (savePaletteSummariesTimer) clearTimeout(savePaletteSummariesTimer);
                    savePaletteSummariesTimer = setTimeout(() => {
                        savePaletteSummariesTimer = null;
                        try {
                            localStorage.setItem(PALETTE_SUMMARY_STORAGE_KEY, JSON.stringify(persistedPaletteSummaries));
                        } catch (_e) { /* ignore quota */ }
                    }, 500);
                }

                // 将主题对象浓缩为 ~180 字节真实配色+本地背景摘要，只扫描前 3500 字符，立即丢弃几 MB 的 custom_css
                function summarizeThemeColorsOnly(themeObj) {
                    if (!themeObj || themeObj.__baibaokuLazyTheme === true) return null;
                    const fullCss = typeof themeObj.custom_css === 'string' ? themeObj.custom_css : '';
                    const headCss = fullCss.slice(0, 3500);
                    const radiusMatch = headCss.match(/border-radius\s*:\s*(\d{1,2})px/i);
                    const cssLocalBg = findOfflineLocalBgInCustomCss(headCss);
                    return {
                        main_text_color: findOfflineCssVarInCustomCss(headCss, '--SmartThemeBodyColor') || themeObj.main_text_color || '',
                        italics_text_color: findOfflineCssVarInCustomCss(headCss, '--SmartThemeEmColor') || themeObj.italics_text_color || '',
                        quote_text_color: findOfflineCssVarInCustomCss(headCss, '--SmartThemeQuoteColor') || themeObj.quote_text_color || '',
                        blur_tint_color: findOfflineCssVarInCustomCss(headCss, '--SmartThemeBlurTintColor') || themeObj.blur_tint_color || '',
                        chat_tint_color: findOfflineCssVarInCustomCss(headCss, '--SmartThemeChatTintColor') || themeObj.chat_tint_color || '',
                        bot_mes_blur_tint_color: findOfflineCssVarInCustomCss(headCss, '--SmartThemeBotMesBlurTintColor') || themeObj.bot_mes_blur_tint_color || '',
                        user_mes_blur_tint_color: findOfflineCssVarInCustomCss(headCss, '--SmartThemeUserMesBlurTintColor') || themeObj.user_mes_blur_tint_color || '',
                        border_color: findOfflineCssVarInCustomCss(headCss, '--SmartThemeBorderColor') || themeObj.border_color || '',
                        bodyBg: findOfflineBodyBackdropInCustomCss(headCss) || '',
                        bubbleRadius: radiusMatch ? `${Math.min(12, Math.max(2, Number(radiusMatch[1])))}px` : '4px',
                        localCssBg: cssLocalBg && !cssLocalBg.primary.startsWith('data:') ? cssLocalBg.primary : '',
                        hasCss: /\S/.test(headCss) || fullCss.length > 0,
                        hasNet: /url\(\s*['"]?https?:\/\//i.test(headCss) || (fullCss.length <= 120000 && (fullCss.includes('https://') || fullCss.includes('http://'))),
                    };
                }

                function recordCurrentActiveThemePaletteFromMemory() {
                    const curName = originalSelect.value || (powerUserSettings && powerUserSettings.theme) || '';
                    if (!curName || !powerUserSettings) return;
                    if (powerUserSettings.main_text_color) {
                        const summary = summarizeThemeColorsOnly(powerUserSettings);
                        if (summary) {
                            persistedPaletteSummaries[curName] = summary;
                            queueSavePaletteSummaries();
                        }
                    }
                }

                function buildFallbackSeededSummary(themeName) {
                    let hash = 0;
                    const str = String(themeName || 'default');
                    for (let i = 0; i < str.length; i++) {
                        hash = ((hash << 5) - hash + str.charCodeAt(i)) | 0;
                    }
                    const hue = Math.abs(hash) % 360;
                    const isLightGuess = /日间|浅色|白|粉|昼|少女|甜|light|day|cream|pink|sweet|journal/i.test(str);
                    if (isLightGuess) {
                        return {
                            main_text_color: 'rgba(62, 50, 56, 1)',
                            italics_text_color: `hsla(${hue}, 28%, 46%, 1)`,
                            quote_text_color: `hsla(${hue}, 62%, 48%, 1)`,
                            blur_tint_color: `hsla(${hue}, 38%, 95%, 0.88)`,
                            chat_tint_color: `hsla(${hue}, 32%, 97%, 0.82)`,
                            bot_mes_blur_tint_color: `hsla(${hue}, 40%, 92%, 0.78)`,
                            user_mes_blur_tint_color: `hsla(${(hue + 25) % 360}, 42%, 90%, 0.78)`,
                            border_color: `hsla(${hue}, 30%, 72%, 0.42)`,
                            custom_css: '',
                        };
                    }
                    return {
                        main_text_color: 'rgba(226, 228, 236, 1)',
                        italics_text_color: `hsla(${hue}, 25%, 68%, 1)`,
                        quote_text_color: `hsla(${hue}, 72%, 68%, 1)`,
                        blur_tint_color: `hsla(${hue}, 24%, 14%, 0.86)`,
                        chat_tint_color: `hsla(${hue}, 22%, 12%, 0.76)`,
                        bot_mes_blur_tint_color: `hsla(${hue}, 26%, 20%, 0.68)`,
                        user_mes_blur_tint_color: `hsla(${(hue + 25) % 360}, 28%, 22%, 0.68)`,
                        border_color: `hsla(${hue}, 30%, 55%, 0.32)`,
                        custom_css: '',
                    };
                }

                function lookupBoundBgForTheme(themeName, explicitBg) {
                    if (explicitBg) return explicitBg;
                    if (!themeName || typeof themeBackgroundBindings !== 'object' || !themeBackgroundBindings) return '';
                    if (themeBackgroundBindings[themeName]) return themeBackgroundBindings[themeName];
                    const base = stripThemeTagsBase(themeName).toLowerCase();
                    if (!base) return '';
                    const matches = Object.keys(themeBackgroundBindings).filter(k => stripThemeTagsBase(k).toLowerCase() === base);
                    return matches.length === 1 ? themeBackgroundBindings[matches[0]] : '';
                }

                async function getResolvedOfflinePalette(themeName, boundBgFile) {
                    const resolvedBg = lookupBoundBgForTheme(themeName, boundBgFile);
                    boundBgFile = resolvedBg;
                    const cacheKey = `${themeName}::${boundBgFile || ''}`;
                    if (resolvedThemePaletteCache.has(cacheKey)) {
                        return resolvedThemePaletteCache.get(cacheKey);
                    }

                    let summaryObj = persistedPaletteSummaries[themeName] || null;
                    if (!summaryObj && typeof window.baibaokuHydrateTheme === 'function') {
                        const singleFull = await fetchFullThemeFromServer(themeName);
                        if (singleFull) {
                            summaryObj = summarizeThemeColorsOnly(singleFull);
                            if (summaryObj) {
                                persistedPaletteSummaries[themeName] = summaryObj;
                                queueSavePaletteSummaries();
                            }
                        }
                    }

                    let palette;
                    if (summaryObj) {
                        palette = extractOfflinePalette({
                            ...summaryObj,
                            custom_css: summaryObj.bodyBg ? `body { background: ${summaryObj.bodyBg}; }` : '',
                        }, boundBgFile);
                        palette.hasCustomCss = Boolean(summaryObj.hasCss);
                        palette.hasNetworkArt = Boolean(summaryObj.hasNet);
                    } else {
                        palette = extractOfflinePalette(buildFallbackSeededSummary(themeName), boundBgFile);
                    }

                    resolvedThemePaletteCache.set(cacheKey, palette);
                    return palette;
                }

                // 提取全部旧主题真实配色并立刻清空大数组释放内存（手动点击或打开设置抽屉后空闲自动执行一次）
                async function syncAllOfflineThemePalettesOnce({ silent = false } = {}) {
                    if (isSyncingOfflinePalettes) return;
                    isSyncingOfflinePalettes = true;
                    if (!silent) showLoader();
                    try {
                        let themes = await getAllThemesFromAPI();
                        let count = 0;
                        for (let i = 0; i < themes.length; i++) {
                            let t = themes[i];
                            themes[i] = null; // 立即断开大体积 custom_css 引用以便 GC 回收
                            if (!t || !t.name) continue;
                            if (t.__baibaokuLazyTheme === true && typeof fetchFullThemeFromServer === 'function') {
                                t = await fetchFullThemeFromServer(t.name);
                            }
                            const tName = t.name;
                            const s = summarizeThemeColorsOnly(t);
                            t = null;
                            if (s && tName) {
                                persistedPaletteSummaries[tName] = s;
                                count++;
                            }
                        }
                        themes.length = 0;
                        themes = null;
                        try {
                            localStorage.setItem(PALETTE_SUMMARY_STORAGE_KEY, JSON.stringify(persistedPaletteSummaries));
                        } catch (_qe) { /* ignore quota */ }
                        resolvedThemePaletteCache.clear();
                        if (themeViewMode === 'gallery') {
                            await redrawThemeGallery();
                        }
                        if (!silent) {
                            toastr.success(`已提取并缓存 ${count} 个主题的真实配色（已释放原始内存）！`);
                        }
                    } catch (err) {
                        console.error('[Theme Manager] 提取配色失败:', err);
                        if (!silent) {
                            toastr.error(`提取配色失败：${err.message}`);
                        }
                    } finally {
                        isSyncingOfflinePalettes = false;
                        if (!silent) hideLoader();
                    }
                }

                function scheduleAutoPaletteIndexIfNeeded() {
                    if (hasAttemptedAutoPaletteSync || isSyncingOfflinePalettes) return;
                    const missing = allParsedThemes.some(t => !Object.prototype.hasOwnProperty.call(persistedPaletteSummaries, t.value));
                    if (!missing) {
                        hasAttemptedAutoPaletteSync = true;
                        return;
                    }
                    hasAttemptedAutoPaletteSync = true;
                    setTimeout(() => {
                        syncAllOfflineThemePalettesOnce({ silent: true });
                    }, 380);
                }

                // ===================== 三改新增 1：OKLCH 彩度显著度「主题 + 绑定背景图」整体色系识别引擎（支持 6色 / 12色 一键秒切） =====================
                const COLOR_12_DEFS = [
                    { id: '粉色', label: '粉色', dot: '#f48fb1', g6: '粉红系' },
                    { id: '红色', label: '红色', dot: '#e55353', g6: '粉红系' },
                    { id: '橙黄色', label: '橙黄色', dot: '#f5a623', g6: '米棕暖黄' },
                    { id: '米色', label: '米色', dot: '#e6d5b8', g6: '米棕暖黄' },
                    { id: '棕色', label: '棕色', dot: '#8d6e63', g6: '米棕暖黄' },
                    { id: '绿色', label: '绿色', dot: '#66bb6a', g6: '蓝绿系' },
                    { id: '蓝色', label: '蓝色', dot: '#5c9ce6', g6: '蓝绿系' },
                    { id: '紫色', label: '紫色', dot: '#ab7df6', g6: '紫色系' },
                    { id: '白色', label: '白色', dot: '#f5f6f8', g6: '白灰浅色' },
                    { id: '浅灰色', label: '浅灰色', dot: '#c5cad3', g6: '白灰浅色' },
                    { id: '灰色', label: '灰色', dot: '#7b818f', g6: '黑灰暗色' },
                    { id: '黑色', label: '黑色', dot: '#262932', g6: '黑灰暗色' },
                ];
                const COLOR_6_DEFS = [
                    { id: '粉红系', label: '粉红系', dot: '#f06292' },
                    { id: '米棕暖黄', label: '米棕暖黄', dot: '#d7b377' },
                    { id: '蓝绿系', label: '蓝绿系', dot: '#4fc3f7' },
                    { id: '紫色系', label: '紫色系', dot: '#ab7df6' },
                    { id: '白灰浅色', label: '白灰浅色', dot: '#eceff4' },
                    { id: '黑灰暗色', label: '黑灰暗色', dot: '#3b404d' },
                ];
                const COLOR_12_TO_6 = new Map(COLOR_12_DEFS.map(d => [d.id, d.g6]));
                const COLOR_DOT_MAP = new Map([
                    ...COLOR_12_DEFS.map(d => [d.id, d.dot]),
                    ...COLOR_6_DEFS.map(d => [d.id, d.dot]),
                ]);
                const VALID_COLOR_12_SET = new Set(COLOR_12_DEFS.map(d => d.id));

                let themeColorCache = {};
                try {
                    const rawColorCache = localStorage.getItem(THEME_COLOR_CACHE_KEY);
                    if (rawColorCache) {
                        const parsedCC = JSON.parse(rawColorCache);
                        if (parsedCC && typeof parsedCC === 'object') themeColorCache = parsedCC;
                    }
                } catch (_cce) { /* ignore */ }

                let colorCacheSaveTimer = null;
                function queueSaveThemeColorCache() {
                    if (colorCacheSaveTimer) return;
                    colorCacheSaveTimer = setTimeout(() => {
                        colorCacheSaveTimer = null;
                        try {
                            localStorage.setItem(THEME_COLOR_CACHE_KEY, JSON.stringify(themeColorCache));
                        } catch (_e) { /* ignore quota */ }
                    }, 350);
                }

                function srgbToOklch(r8, g8, b8) {
                    const toLin = (v) => {
                        const s = Math.max(0, Math.min(255, v)) / 255;
                        return s <= 0.04045 ? (s / 12.92) : Math.pow((s + 0.055) / 1.055, 2.4);
                    };
                    const r = toLin(r8);
                    const g = toLin(g8);
                    const b = toLin(b8);
                    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
                    const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
                    const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
                    const L = 0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s;
                    const a = 1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s;
                    const bk = 0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s;
                    const C = Math.hypot(a, bk);
                    let h = (Math.atan2(bk, a) * 180) / Math.PI;
                    if (h < 0) h += 360;
                    return { L, C, h };
                }

                function classifySingleOklchPixel(L, C, h) {
                    // 极暗像素直接归入黑色，防止深色底微小噪点误判为深蓝/深棕
                    if (L < 0.23 && C < 0.048) return { bucket: '黑色', isChromatic: false, salience: 0 };

                    // 米色/奶油色（高明度、温和低彩度暖黄调）
                    if (L >= 0.73 && C >= 0.013 && C < 0.058 && h >= 42 && h < 112) {
                        return { bucket: '米色', isChromatic: true, salience: 0.75 + C * 6 };
                    }
                    // 低饱和浅粉/莫兰迪粉/浅紫/天蓝自适应（解决浅粉与白底大面积柔粉误判为白色的问题！）
                    const minChroma = L >= 0.76 ? 0.016 : (L <= 0.35 ? 0.032 : 0.024);
                    if (C < minChroma) {
                        if (L < 0.27) return { bucket: '黑色', isChromatic: false, salience: 0 };
                        if (L < 0.62) return { bucket: '灰色', isChromatic: false, salience: 0 };
                        if (L < 0.84) return { bucket: '浅灰色', isChromatic: false, salience: 0 };
                        return { bucket: '白色', isChromatic: false, salience: 0 };
                    }

                    const salience = 1 + Math.min(2.4, C * 11);

                    // 棕色 / 可可咖色（中低明度暖橙黄红区间）
                    if (h >= 24 && h < 98 && L >= 0.18 && L < 0.60 && C < 0.118) {
                        return { bucket: '棕色', isChromatic: true, salience };
                    }
                    // 红色 vs 粉色
                    if (h >= 330 || h < 38) {
                        if (L < 0.61 && C >= 0.088 && (h >= 348 || h < 36)) {
                            return { bucket: '红色', isChromatic: true, salience: salience * 1.12 };
                        }
                        return { bucket: '粉色', isChromatic: true, salience: salience * 1.08 };
                    }
                    // 橙黄色
                    if (h >= 38 && h < 116) {
                        if (L >= 0.76 && C < 0.056) return { bucket: '米色', isChromatic: true, salience };
                        return { bucket: '橙黄色', isChromatic: true, salience };
                    }
                    // 绿色
                    if (h >= 116 && h < 196) {
                        return { bucket: '绿色', isChromatic: true, salience };
                    }
                    // 蓝色
                    if (h >= 196 && h < 276) {
                        return { bucket: '蓝色', isChromatic: true, salience };
                    }
                    // 紫色 (276..330)
                    return { bucket: '紫色', isChromatic: true, salience };
                }

                // 基于像素集合（来自真实预览缩略图，或「绑定本地背景图 + 主题配色层」合成采样）判定 12 色系
                function classifyRgbSamplesToColor12(rgbWeights) {
                    if (!Array.isArray(rgbWeights) || rgbWeights.length === 0) return '灰色';
                    const neutralVotes = { '黑色': 0, '灰色': 0, '浅灰色': 0, '白色': 0 };
                    const chromaVotes = {
                        '粉色': 0, '红色': 0, '橙黄色': 0, '米色': 0,
                        '棕色': 0, '绿色': 0, '蓝色': 0, '紫色': 0,
                    };
                    let totalWeight = 0;
                    let chromaticAreaWeight = 0;
                    let vividAreaWeight = 0;

                    for (const item of rgbWeights) {
                        const w = item.w > 0 ? item.w : 1;
                        const { L, C, h } = srgbToOklch(item.r, item.g, item.b);
                        const res = classifySingleOklchPixel(L, C, h);
                        totalWeight += w;
                        if (res.isChromatic) {
                            chromaticAreaWeight += w;
                            if (C >= 0.055) vividAreaWeight += w;
                            chromaVotes[res.bucket] = (chromaVotes[res.bucket] || 0) + w * res.salience;
                        } else {
                            neutralVotes[res.bucket] = (neutralVotes[res.bucket] || 0) + w;
                        }
                    }

                    if (totalWeight <= 0) return '灰色';
                    const chromaRatio = chromaticAreaWeight / totalWeight;
                    const vividRatio = vividAreaWeight / totalWeight;

                    // 只要有色面积占比 >= 16%（或白底/黑底上有 >= 9% 高饱和主视觉装饰），优先呈现有色主题氛围！
                    if (chromaRatio >= 0.16 || vividRatio >= 0.09) {
                        let bestC = '粉色';
                        let bestScore = -1;
                        for (const [k, v] of Object.entries(chromaVotes)) {
                            if (v > bestScore) {
                                bestScore = v;
                                bestC = k;
                            }
                        }
                        if (bestScore > 0) return bestC;
                    }

                    let bestN = '灰色';
                    let bestNScore = -1;
                    for (const [k, v] of Object.entries(neutralVotes)) {
                        if (v > bestNScore) {
                            bestNScore = v;
                            bestN = k;
                        }
                    }
                    return bestN;
                }

                let sharedColorSampleCanvas = null;
                function sampleImageElementRgb(imgEl, gridDim = 24) {
                    if (!imgEl) return null;
                    if (!sharedColorSampleCanvas) {
                        sharedColorSampleCanvas = document.createElement('canvas');
                    }
                    sharedColorSampleCanvas.width = gridDim;
                    sharedColorSampleCanvas.height = gridDim;
                    const ctx = sharedColorSampleCanvas.getContext('2d', { willReadFrequently: true });
                    if (!ctx || typeof ctx.getImageData !== 'function') return null;
                    ctx.clearRect(0, 0, gridDim, gridDim);
                    ctx.drawImage(imgEl, 0, 0, gridDim, gridDim);
                    const imgData = ctx.getImageData(0, 0, gridDim, gridDim)?.data;
                    if (!imgData || imgData.length < 4) return null;
                    const samples = [];
                    for (let i = 0; i < imgData.length; i += 4) {
                        const alpha = imgData[i + 3] / 255;
                        if (alpha < 0.08) continue;
                        samples.push({ r: imgData[i], g: imgData[i + 1], b: imgData[i + 2], w: alpha });
                    }
                    return samples.length > 0 ? samples : null;
                }

                function loadLocalImgForColorSample(srcUrl, timeoutMs = 1800) {
                    if (!srcUrl) return Promise.resolve(null);
                    return new Promise(resolve => {
                        let settled = false;
                        const finish = (val) => {
                            if (settled) return;
                            settled = true;
                            clearTimeout(timer);
                            resolve(val);
                        };
                        const timer = setTimeout(() => finish(null), timeoutMs);
                        const im = new Image();
                        im.onload = () => finish(im);
                        im.onerror = () => finish(null);
                        im.src = srcUrl;
                    });
                }

                function blendRgbaOverRgb(fgRgba, bgRgb) {
                    if (!fgRgba) return bgRgb;
                    const a = Math.max(0, Math.min(1, Number.isFinite(fgRgba.a) ? fgRgba.a : 1));
                    return {
                        r: Math.round(fgRgba.r * a + bgRgb.r * (1 - a)),
                        g: Math.round(fgRgba.g * a + bgRgb.g * (1 - a)),
                        b: Math.round(fgRgba.b * a + bgRgb.b * (1 - a)),
                    };
                }

                function buildPaletteVirtualSamples(palette) {
                    const p = palette || extractOfflinePalette(null, null);
                    const base = parseCssColorToRgba(p.baseBackdrop) || { r: 28, g: 30, b: 38, a: 1 };
                    const baseRgb = { r: base.r, g: base.g, b: base.b };
                    const chatRgb = blendRgbaOverRgb(parseCssColorToRgba(p.chatTint), baseRgb);
                    const botRgb = blendRgbaOverRgb(parseCssColorToRgba(p.botTint), chatRgb);
                    const userRgb = blendRgbaOverRgb(parseCssColorToRgba(p.userTint), chatRgb);
                    const quoteRgba = parseCssColorToRgba(p.quoteText);
                    const out = [
                        { ...baseRgb, w: 38 },
                        { ...chatRgb, w: 26 },
                        { ...botRgb, w: 22 },
                        { ...userRgb, w: 8 },
                    ];
                    if (quoteRgba) {
                        out.push({ r: quoteRgba.r, g: quoteRgba.g, b: quoteRgba.b, w: 6 });
                    }
                    return out;
                }

                function buildThemeColorSignature(themeName) {
                    const hasP = themesWithPreviewImage.has(themeName) ? '1' : '0';
                    const bBg = themeBackgroundBindings[themeName] || '';
                    const pSum = persistedPaletteSummaries[themeName];
                    const lBg = pSum?.localBg || '';
                    const sumTag = pSum ? `${pSum.base || ''}_${pSum.bot || ''}_${pSum.quote || ''}` : '0';
                    return `${hasP}|${bBg}|${lBg}|${sumTag}`;
                }

                // 核心：计算单个主题的 12 色系分类（有抓拍读抓拍；没抓拍但绑了背景图直接读本地绑定背景缩略图并与主题气泡色融合识别！）
                async function classifySingleThemeColor(themeName, { force = false } = {}) {
                    if (!themeName) return '灰色';
                    const sig = buildThemeColorSignature(themeName);
                    const cached = themeColorCache[themeName];
                    if (!force && cached && cached.sig === sig && VALID_COLOR_12_SET.has(cached.c12)) {
                        return cached.c12;
                    }

                    let c12 = null;

                    // 1. 若已有抓拍/上传的真实预览图（天然包含主题装饰 + 绑定的背景图），直接采样预览缩略图
                    if (themesWithPreviewImage.has(themeName)) {
                        try {
                            const blob = await getThemePreviewImage(themeName);
                            if (blob) {
                                const objUrl = URL.createObjectURL(blob);
                                try {
                                    const im = await loadLocalImgForColorSample(objUrl, 1500);
                                    const samples = sampleImageElementRgb(im, 24);
                                    if (samples) {
                                        c12 = classifyRgbSamplesToColor12(samples);
                                    }
                                } finally {
                                    URL.revokeObjectURL(objUrl);
                                }
                            }
                        } catch (_pe) { /* fallback below */ }
                    }

                    // 2. 若尚未抓拍，但绑定了本地背景图（或主题自带本地背景图），直接读取本地背景缩略图并与主题配色叠加融合识别（0外网流量！）
                    const boundBg = themeBackgroundBindings[themeName];
                    const palette = await getResolvedOfflinePalette(themeName, boundBg);
                    if (!c12 && palette && palette.localBgThumb) {
                        let bgImg = await loadLocalImgForColorSample(palette.localBgThumb, 1600);
                        if (!bgImg && palette.localBgFallback && palette.localBgFallback !== palette.localBgThumb) {
                            bgImg = await loadLocalImgForColorSample(palette.localBgFallback, 1800);
                        }
                        const bgSamples = sampleImageElementRgb(bgImg, 24);
                        if (bgSamples && bgSamples.length > 0) {
                            const botRgba = parseCssColorToRgba(palette.botTint);
                            const chatRgba = parseCssColorToRgba(palette.chatTint);
                            const quoteRgba = parseCssColorToRgba(palette.quoteText);
                            const compositeSamples = [];
                            for (let idx = 0; idx < bgSamples.length; idx++) {
                                const px = bgSamples[idx];
                                // 约 66% 区域直接呈现绑定背景图原色，约 34% 区域模拟半透明/不透明主题聊天框叠在绑定背景图上的真实视觉融合色！
                                if (idx % 3 === 0 && (botRgba || chatRgba)) {
                                    const mid = blendRgbaOverRgb(chatRgba, px);
                                    const top = blendRgbaOverRgb(botRgba, mid);
                                    compositeSamples.push({ ...top, w: px.w * 0.95 });
                                } else {
                                    compositeSamples.push(px);
                                }
                            }
                            if (quoteRgba) {
                                compositeSamples.push({ r: quoteRgba.r, g: quoteRgba.g, b: quoteRgba.b, w: bgSamples.length * 0.04 });
                            }
                            c12 = classifyRgbSamplesToColor12(compositeSamples);
                        }
                    }

                    // 3. 既未抓拍也未绑定本地背景图时，按主题真实 CSS 配色摘要识别
                    if (!c12) {
                        c12 = classifyRgbSamplesToColor12(buildPaletteVirtualSamples(palette));
                    }

                    if (!VALID_COLOR_12_SET.has(c12)) c12 = '灰色';
                    themeColorCache[themeName] = { c12, sig };
                    queueSaveThemeColorCache();
                    return c12;
                }

                function getThemeCachedColor12Sync(themeName) {
                    const cached = themeColorCache[themeName];
                    if (cached && VALID_COLOR_12_SET.has(cached.c12)) return cached.c12;
                    // 尚未异步采样绑定背景图前，先用内存配色即时给一个零延迟初值，后台分批扫完后自动刷新为精准融合色
                    const boundBg = themeBackgroundBindings[themeName];
                    const summary = persistedPaletteSummaries[themeName];
                    const quickPalette = summary ? summaryToResolvedPalette(summary, boundBg) : extractOfflinePalette(null, boundBg);
                    return classifyRgbSamplesToColor12(buildPaletteVirtualSamples(quickPalette));
                }

                function getActiveColorDefs(granularity) {
                    return Number(granularity) === 6 ? COLOR_6_DEFS : COLOR_12_DEFS;
                }

                function mapColor12ToActiveGroup(c12, granularity) {
                    if (Number(granularity) === 6) {
                        return COLOR_12_TO_6.get(c12) || '黑灰暗色';
                    }
                    return VALID_COLOR_12_SET.has(c12) ? c12 : '灰色';
                }

                // ===================== 三改新增 2：🛡️ 界面防透底护眼模式（自动消除其他抽屉/扩展菜单透明透出聊天主页文字） =====================
                function injectAndSyncOpaquePanelShield(enabled) {
                    const rootEl = document.documentElement;
                    if (!rootEl || !document.body) return;

                    let styleEl = document.getElementById('tm-opaque-panels-style');
                    if (!enabled) {
                        rootEl.removeAttribute('data-tm-opaque-panels');
                        if (styleEl) styleEl.remove();
                        return;
                    }

                    // 读取当前主题的真实文字色与底色色相，调配出 98.5% 不透明度的同色系护眼面板底色（粉色主题垫柔粉白、暗黑主题垫深灰黑，零 backdrop-filter 卡顿！）
                    const rcs = window.getComputedStyle(rootEl);
                    const bcs = window.getComputedStyle(document.body);
                    const bodyTextCol = parseCssColorToRgba(rcs.getPropertyValue('--SmartThemeBodyColor').trim()) || { r: 220, g: 220, b: 226, a: 1 };
                    const textLuma = 0.299 * bodyTextCol.r + 0.587 * bodyTextCol.g + 0.114 * bodyTextCol.b;
                    const needLightSurface = textLuma < 138;

                    const tintCandidates = [
                        parseCssColorToRgba(rcs.getPropertyValue('--SmartThemeBlurTintColor').trim()),
                        parseCssColorToRgba(rcs.getPropertyValue('--SmartThemeChatTintColor').trim()),
                        parseCssColorToRgba(bcs.backgroundColor),
                    ];

                    let surfR = needLightSurface ? 252 : 26;
                    let surfG = needLightSurface ? 249 : 28;
                    let surfB = needLightSurface ? 250 : 35;

                    for (const cand of tintCandidates) {
                        if (!cand || cand.a <= 0.01) continue;
                        const cLuma = 0.299 * cand.r + 0.587 * cand.g + 0.114 * cand.b;
                        if (needLightSurface && cLuma >= 148) {
                            surfR = Math.round(cand.r * 0.84 + 253 * 0.16);
                            surfG = Math.round(cand.g * 0.84 + 251 * 0.16);
                            surfB = Math.round(cand.b * 0.84 + 252 * 0.16);
                            break;
                        }
                        if (!needLightSurface && cLuma <= 122) {
                            surfR = Math.round(cand.r * 0.86 + 22 * 0.14);
                            surfG = Math.round(cand.g * 0.86 + 24 * 0.14);
                            surfB = Math.round(cand.b * 0.86 + 30 * 0.14);
                            break;
                        }
                    }

                    const solidBg = `rgba(${surfR}, ${surfG}, ${surfB}, 0.985)`;
                    const solidBorder = needLightSurface
                        ? 'rgba(140, 120, 130, 0.28)'
                        : 'rgba(255, 255, 255, 0.16)';

                    rootEl.style.setProperty('--tm-solid-panel-bg', solidBg);
                    rootEl.style.setProperty('--tm-solid-panel-border', solidBorder);
                    rootEl.setAttribute('data-tm-opaque-panels', '1');

                    if (!styleEl) {
                        styleEl = document.createElement('style');
                        styleEl.id = 'tm-opaque-panels-style';
                        styleEl.textContent = `
/* 美化批量管理器（懒人三改）：界面防透底护眼模式（仅作用于打开的设置抽屉、背景面板、左下角扩展菜单与弹窗，完全不影响聊天主页 #chat） */
html[data-tm-opaque-panels="1"] body #top-settings-holder .drawer-content.openDrawer,
html[data-tm-opaque-panels="1"] body #left-nav-panel.openDrawer,
html[data-tm-opaque-panels="1"] body #right-nav-panel.openDrawer,
html[data-tm-opaque-panels="1"] body #Backgrounds.openDrawer,
html[data-tm-opaque-panels="1"] body #user-settings-block.openDrawer,
html[data-tm-opaque-panels="1"] body #rm_extensions_block.openDrawer,
html[data-tm-opaque-panels="1"] body #WorldInfo.openDrawer,
html[data-tm-opaque-panels="1"] body #PersonaManagement.openDrawer {
    background-color: var(--tm-solid-panel-bg) !important;
    opacity: 1 !important;
}
html[data-tm-opaque-panels="1"] body #extensionsMenu,
html[data-tm-opaque-panels="1"] body #options,
html[data-tm-opaque-panels="1"] body .options-content,
html[data-tm-opaque-panels="1"] body dialog.popup[open],
html[data-tm-opaque-panels="1"] body .swal2-popup {
    background-color: var(--tm-solid-panel-bg) !important;
    border-color: var(--tm-solid-panel-border) !important;
    box-shadow: 0 10px 30px rgba(0, 0, 0, 0.24) !important;
}
`;
                    }
                    // 始终挂载在 body 最末尾（晚于酒馆主题注入的 <style id="custom-style">），确保稳赢透明主题的 !important
                    const customSt = document.getElementById('custom-style');
                    const bodyKids = Array.from(document.body.children || []);
                    if (!styleEl.parentElement || (customSt && customSt.parentElement === document.body && bodyKids.indexOf(styleEl) < bodyKids.indexOf(customSt))) {
                        document.body.appendChild(styleEl);
                    }
                }

                function buildOfflineMiniPreviewHTML(displayName, palette) {
                    const p = palette || extractOfflinePalette(null, null);
                    const styleVars = [
                        `--tm-p-base:${escapeHtml(p.baseBackdrop)}`,
                        `--tm-p-text:${escapeHtml(p.mainText)}`,
                        `--tm-p-em:${escapeHtml(p.emText)}`,
                        `--tm-p-quote:${escapeHtml(p.quoteText)}`,
                        `--tm-p-blur:${escapeHtml(p.blurTint)}`,
                        `--tm-p-chat:${escapeHtml(p.chatTint)}`,
                        `--tm-p-bot:${escapeHtml(p.botTint)}`,
                        `--tm-p-user:${escapeHtml(p.userTint)}`,
                        `--tm-p-border:${escapeHtml(p.borderCol)}`,
                        `--tm-p-radius:${escapeHtml(p.bubbleRadius)}`,
                    ].join(';');
                    const hasLocalBg = Boolean(p.localBgThumb);
                    const onErrorScript = p.localBgFallback
                        ? `if(!this.dataset.triedFb){this.dataset.triedFb='1';this.src='${escapeHtml(p.localBgFallback)}';}else{this.style.display='none';this.parentElement&&this.parentElement.classList.remove('has-local-bg');}`
                        : `this.style.display='none';this.parentElement&&this.parentElement.classList.remove('has-local-bg');`;
                    const bgImgTag = hasLocalBg
                        ? `<img class="tm-mini-bg-img" loading="lazy" decoding="async" src="${escapeHtml(p.localBgThumb)}" alt="" onerror="${onErrorScript}">`
                        : '';
                    let badgeLabel = '配色预览';
                    if (p.hasBoundBg) {
                        badgeLabel = p.hasNetworkArt ? '🖼️ 绑图·含网图' : '🖼️ 已绑背景';
                    } else if (hasLocalBg) {
                        badgeLabel = '🖼️ 本地背景';
                    } else if (p.hasNetworkArt) {
                        badgeLabel = '配色·含网图';
                    } else if (p.hasCustomCss) {
                        badgeLabel = '配色·含CSS';
                    }
                    return `
                        <div class="tm-mini-preview${hasLocalBg ? ' has-local-bg' : ''}" style="${styleVars}" aria-label="${escapeHtml(displayName)} 离线配色预览">
                            ${bgImgTag}
                            <div class="tm-mini-topbar">
                                <span class="tm-mini-dot"></span>
                                <span class="tm-mini-dot is-accent"></span>
                                <span class="tm-mini-dot"></span>
                                <span class="tm-mini-dot"></span>
                                <span class="tm-mini-dot"></span>
                            </div>
                            <div class="tm-mini-chat">
                                <div class="tm-mini-msg-bot">
                                    <span class="tm-mini-avatar"></span>
                                    <div class="tm-mini-lines">
                                        <span class="tm-mini-name">Char</span>
                                        <span class="tm-mini-sample"><span class="tm-mini-em">*微怔*</span> <span class="tm-mini-q">“你好呀”</span></span>
                                    </div>
                                </div>
                                <div class="tm-mini-msg-user">正文与<span class="tm-mini-q">“对话”</span></div>
                            </div>
                            <div class="tm-mini-footer">
                                <div class="tm-mini-swatches">
                                    <span class="tm-mini-swatch" style="background:${escapeHtml(p.mainText)}" title="正文色"></span>
                                    <span class="tm-mini-swatch" style="background:${escapeHtml(p.quoteText)}" title="引号高亮色"></span>
                                    <span class="tm-mini-swatch" style="background:${escapeHtml(p.emText)}" title="斜体动作色"></span>
                                    <span class="tm-mini-swatch" style="background:${escapeHtml(p.botTint)}" title="气泡底色"></span>
                                </div>
                                <span class="tm-mini-tag">${badgeLabel}</span>
                            </div>
                        </div>`;
                }

                // ---------- 手机端防崩超轻量版：聊天消息板块 (.mes) 1:1 等比抓拍引擎（严格节点/内存上限保护） ----------
                const TRANSPARENT_1PX_GIF = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
                const VOID_HTML_TAGS = new Set(['AREA', 'BASE', 'BR', 'COL', 'EMBED', 'HR', 'IMG', 'INPUT', 'LINK', 'META', 'PARAM', 'SOURCE', 'TRACK', 'WBR']);
                const SKIP_CLONE_TAGS = new Set(['SCRIPT', 'STYLE', 'IFRAME', 'VIDEO', 'AUDIO', 'OBJECT', 'EMBED', 'NOSCRIPT', 'TEXTAREA', 'SELECT']);
                const SKIP_CLONE_CLASS_RE = /\b(?:mes_buttons|mes_edit_buttons|swipe_left|swipe_right|swipes-counter|mes_reasoning|mes_thought|edit_textarea)\b/;
                // 完整保留约 84 个核心布局（含 Grid / Flex / 绝对定位 0px / nowrap）与多层贴纸背景/双色缝线边框属性，既 1:1 还原复杂美化又不超手机内存
                const CURATED_VISUAL_PROPS = [
                    'display', 'visibility', 'position', 'top', 'right', 'bottom', 'left', 'z-index', 'float', 'clear',
                    'box-sizing', 'width', 'height', 'min-width', 'min-height', 'max-width', 'max-height', 'aspect-ratio',
                    'margin-top', 'margin-right', 'margin-bottom', 'margin-left',
                    'padding-top', 'padding-right', 'padding-bottom', 'padding-left',
                    'flex-direction', 'flex-wrap', 'flex-grow', 'flex-shrink', 'flex-basis',
                    'align-items', 'align-content', 'align-self', 'justify-content', 'justify-items', 'justify-self', 'order',
                    'row-gap', 'column-gap',
                    'grid-template-columns', 'grid-template-rows', 'grid-template-areas',
                    'grid-auto-flow', 'grid-auto-columns', 'grid-auto-rows',
                    'grid-column-start', 'grid-column-end', 'grid-row-start', 'grid-row-end',
                    'background-color', 'background-image', 'background-size', 'background-position', 'background-repeat',
                    'background-clip', 'background-origin', 'background-blend-mode', '-webkit-background-clip',
                    'border-top-width', 'border-top-style', 'border-top-color',
                    'border-right-width', 'border-right-style', 'border-right-color',
                    'border-bottom-width', 'border-bottom-style', 'border-bottom-color',
                    'border-left-width', 'border-left-style', 'border-left-color',
                    'border-radius', 'border-image-source', 'border-image-slice', 'border-image-width', 'border-image-outset', 'border-image-repeat',
                    'outline-width', 'outline-style', 'outline-color', 'outline-offset',
                    'mask-image', 'mask-size', 'mask-position', 'mask-repeat', 'mask-clip', 'mask-origin',
                    '-webkit-mask-image', '-webkit-mask-size', '-webkit-mask-position', '-webkit-mask-repeat',
                    'box-shadow', 'opacity', 'overflow-x', 'overflow-y', 'filter', 'mix-blend-mode', 'clip-path',
                    'color', '-webkit-text-fill-color', '-webkit-text-stroke-width', '-webkit-text-stroke-color',
                    'font-family', 'font-size', 'font-weight', 'font-style', 'line-height', 'letter-spacing',
                    'text-align', 'text-shadow', 'text-transform', 'text-decoration-line', 'text-decoration-color',
                    'white-space', 'word-break', 'overflow-wrap', 'vertical-align',
                    'writing-mode', '-webkit-writing-mode', 'text-orientation', '-webkit-text-orientation',
                    'direction', 'text-indent', 'font-variant',
                    'column-count', 'column-width', 'column-rule-width', 'column-rule-style', 'column-rule-color',
                    'object-fit', 'object-position', 'transform', 'transform-origin',
                ];
                // 仅在可选特效属性为 none 时跳过；绝不跳过 '0px' / '0' / 'auto' / 'nowrap'（否则会导致绝对定位贴纸坍缩为 0x0、Grid 右侧头像跑偏、单行标签断行！）
                const SKIP_WHEN_NONE_PROPS = new Set([
                    'background-image', 'border-image-source', 'mask-image', '-webkit-mask-image',
                    'box-shadow', 'text-shadow', 'transform', 'filter', 'clip-path', 'outline-style',
                    'grid-template-areas', 'text-decoration-line', 'float', 'clear', 'max-width', 'max-height',
                ]);
                const XHTML_NS = 'http://www.w3.org/1999/xhtml';
                const SVG_NS = 'http://www.w3.org/2000/svg';
                const CSS_URL_TOKEN_RE = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^)'"]*))\s*\)/gi;
                const MAX_CAPTURE_NODES = 340;
                const MAX_CAPTURE_TEXT_CHARS = 340;
                const MAX_CAPTURE_UNIQUE_IMAGES = 32;
                const MAX_SVG_MARKUP_CHARS = 2200 * 1024;
                let stCorsProxySupported = null;

                function createXhtmlElement(tagName) {
                    const clean = /^[a-z][a-z0-9]*$/i.test(String(tagName || '')) ? String(tagName).toLowerCase() : 'div';
                    return typeof document.createElementNS === 'function'
                        ? document.createElementNS(XHTML_NS, clean)
                        : document.createElement(clean);
                }

                async function fetchWithAbort(url, init, timeoutMs = 2200) {
                    const controller = new AbortController();
                    const timer = setTimeout(() => controller.abort(), timeoutMs);
                    try {
                        return await fetch(url, { ...init, signal: controller.signal });
                    } finally {
                        clearTimeout(timer);
                    }
                }

                async function downscaleImageBlobPreservingAlpha(blob, maxDim = 220) {
                    const tempUrl = URL.createObjectURL(blob);
                    try {
                        const img = await new Promise((res, rej) => {
                            const im = new Image();
                            im.onload = () => res(im);
                            im.onerror = rej;
                            im.src = tempUrl;
                        });
                        const sw = img.naturalWidth || img.width || maxDim;
                        const sh = img.naturalHeight || img.height || maxDim;
                        const ratio = Math.min(1, maxDim / Math.max(sw, sh));
                        const dw = Math.max(1, Math.round(sw * ratio));
                        const dh = Math.max(1, Math.round(sh * ratio));
                        const c = document.createElement('canvas');
                        c.width = dw;
                        c.height = dh;
                        const cctx = c.getContext('2d');
                        if (!cctx) return TRANSPARENT_1PX_GIF;
                        cctx.imageSmoothingEnabled = true;
                        cctx.imageSmoothingQuality = 'high';
                        cctx.drawImage(img, 0, 0, dw, dh);
                        const webpUrl = c.toDataURL('image/webp', 0.80);
                        if (webpUrl && webpUrl.startsWith('data:image/webp')) return webpUrl;
                        return c.toDataURL('image/png');
                    } catch (_e) {
                        return TRANSPARENT_1PX_GIF;
                    } finally {
                        URL.revokeObjectURL(tempUrl);
                    }
                }

                async function urlToInlinedDataUrl(rawUrl, budgetState, maxDim = 220) {
                    if (!rawUrl || typeof rawUrl !== 'string') return TRANSPARENT_1PX_GIF;
                    const trimmed = rawUrl.trim().replace(/^['"]|['"]$/g, '');
                    if (!trimmed || trimmed === 'none' || trimmed === 'about:blank') return TRANSPARENT_1PX_GIF;
                    if (trimmed.startsWith('data:')) {
                        if (!trimmed.startsWith('data:image/')) return TRANSPARENT_1PX_GIF;
                        if (/^data:image\/svg\+xml(?![^,]*;base64,)/i.test(trimmed)) {
                            try {
                                const commaIdx = trimmed.indexOf(',');
                                if (commaIdx > 0) {
                                    const rawSvgPart = decodeURIComponent(trimmed.slice(commaIdx + 1));
                                    return `data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(rawSvgPart)))}`;
                                }
                            } catch (_e) { /* fallback below */ }
                        }
                        if (trimmed.length <= 36 * 1024 && !trimmed.includes('"')) return trimmed;
                        if (trimmed.length > 5 * 1024 * 1024) return TRANSPARENT_1PX_GIF;
                        const { cacheMap } = budgetState;
                        if (cacheMap.has(trimmed)) return cacheMap.get(trimmed);
                        if (cacheMap.size >= MAX_CAPTURE_UNIQUE_IMAGES) return TRANSPARENT_1PX_GIF;
                        const p = (async () => {
                            try {
                                const blob = await dataUrlToBlob(trimmed);
                                return await downscaleImageBlobPreservingAlpha(blob, maxDim);
                            } catch (_e) {
                                return TRANSPARENT_1PX_GIF;
                            }
                        })();
                        cacheMap.set(trimmed, p);
                        return p;
                    }

                    const { cacheMap } = budgetState;
                    if (cacheMap.has(trimmed)) return cacheMap.get(trimmed);
                    if (cacheMap.size >= MAX_CAPTURE_UNIQUE_IMAGES) return TRANSPARENT_1PX_GIF;

                    const promise = (async () => {
                        let resolvedUrl;
                        try {
                            resolvedUrl = new URL(trimmed, window.location.href).href;
                        } catch (_e) {
                            return TRANSPARENT_1PX_GIF;
                        }
                        const sameOrigin = resolvedUrl.startsWith(window.location.origin) || resolvedUrl.startsWith('blob:');
                        let blob = null;

                        if (sameOrigin) {
                            try {
                                const r = await fetchWithAbort(resolvedUrl, { cache: 'force-cache', credentials: 'same-origin' }, 2200);
                                if (r && r.ok) blob = await r.blob();
                            } catch (_e) { /* ignore */ }
                        } else {
                            // 阶段 1：优先 force-cache 直接读手机浏览器本地磁盘缓存（关梯子也能秒读支持 CORS 的缓存贴纸），再试常规/重刷请求
                            for (const [fetchOpts, tMs] of [
                                [{ mode: 'cors', credentials: 'omit', cache: 'force-cache' }, 1600],
                                [{ mode: 'cors', credentials: 'omit' }, 2400],
                                [{ mode: 'cors', credentials: 'omit', cache: 'reload' }, 2400],
                            ]) {
                                try {
                                    const r = await fetchWithAbort(resolvedUrl, fetchOpts, tMs);
                                    if (r && r.ok) {
                                        const candidate = await r.blob();
                                        if (candidate && candidate.size > 0) {
                                            blob = candidate;
                                            break;
                                        }
                                    }
                                } catch (_e) { /* try next */ }
                            }

                            // 阶段 2：若图床未配置 Access-Control-Allow-Origin 跨域头，尝试酒馆本地 /proxy/ 转发（404 则自动记为未开启，后续跳过）
                            if ((!blob || blob.size === 0) && stCorsProxySupported !== false) {
                                try {
                                    const proxyRes = await fetchWithAbort(`/proxy/${encodeURIComponent(resolvedUrl)}`, { credentials: 'same-origin', cache: 'force-cache' }, 2000);
                                    if (proxyRes.status === 404 || proxyRes.status === 403) {
                                        stCorsProxySupported = false;
                                    } else if (proxyRes.ok) {
                                        const pBlob = await proxyRes.blob();
                                        if (pBlob && pBlob.size > 0 && pBlob.type.startsWith('image/')) {
                                            stCorsProxySupported = true;
                                            blob = pBlob;
                                        }
                                    }
                                } catch (_e) { /* ignore */ }
                            }

                            // 阶段 3：针对无跨域头的第三方图床（如 catbox/postimg/loli 等外链贴纸），仅在抓拍这一刻走双跨域压缩镜像取回轻量 WebP
                            if ((!blob || blob.size === 0) && /^https?:\/\//i.test(resolvedUrl) && (typeof navigator === 'undefined' || navigator.onLine !== false)) {
                                const strippedProto = resolvedUrl.replace(/^https?:\/\//i, '');
                                const isSsl = /^https:\/\//i.test(resolvedUrl);
                                const mirrors = [
                                    `https://wsrv.nl/?url=${encodeURIComponent(resolvedUrl)}&w=${Math.max(180, maxDim)}&output=webp`,
                                    `https://i0.wp.com/${strippedProto}?w=${Math.max(180, maxDim)}${isSsl ? '&ssl=1' : ''}`,
                                ];
                                for (const mirrorUrl of mirrors) {
                                    try {
                                        const mRes = await fetchWithAbort(mirrorUrl, { mode: 'cors', credentials: 'omit', cache: 'force-cache' }, 2800);
                                        if (mRes && mRes.ok) {
                                            const mBlob = await mRes.blob();
                                            if (mBlob && mBlob.size > 0) {
                                                blob = mBlob;
                                                break;
                                            }
                                        }
                                    } catch (_e) { /* try next mirror */ }
                                }
                            }
                        }

                        if (!blob || blob.size === 0 || blob.size > 6 * 1024 * 1024) {
                            return TRANSPARENT_1PX_GIF;
                        }
                        if (blob.size <= 28 * 1024 && (blob.type.startsWith('image/') || /\.(png|webp|gif|svg|jpe?g)$/i.test(resolvedUrl))) {
                            return await blobToDataUrl(blob);
                        }
                        return await downscaleImageBlobPreservingAlpha(blob, maxDim);
                    })();

                    cacheMap.set(trimmed, promise);
                    return promise;
                }

                async function inlineAllCssUrls(cssValue, budgetState, maxDim = 220) {
                    if (!cssValue || typeof cssValue !== 'string' || !/url\(/i.test(cssValue)) return cssValue;
                    const extracted = [];
                    let m;
                    CSS_URL_TOKEN_RE.lastIndex = 0;
                    while ((m = CSS_URL_TOKEN_RE.exec(cssValue)) !== null) {
                        const raw = (m[1] || m[2] || m[3] || '').trim();
                        if (raw) extracted.push(raw);
                    }
                    if (extracted.length === 0) return cssValue;

                    const uniqueUrls = Array.from(new Set(extracted));
                    const resolvedPairs = await Promise.all(uniqueUrls.map(async u => {
                        const inlined = await urlToInlinedDataUrl(u, budgetState, maxDim);
                        return [u, inlined];
                    }));
                    const urlMap = new Map(resolvedPairs);

                    CSS_URL_TOKEN_RE.lastIndex = 0;
                    return cssValue.replace(CSS_URL_TOKEN_RE, (_full, q1, q2, q3) => {
                        const innerUrl = (q1 || q2 || q3 || '').trim();
                        const dataUrl = urlMap.get(innerUrl) || TRANSPARENT_1PX_GIF;
                        return `url("${dataUrl}")`;
                    });
                }

                function resolveCssPseudoContentText(rawContent, srcEl) {
                    if (!rawContent || rawContent === 'none' || rawContent === 'normal' || rawContent === '""' || rawContent === "''") {
                        return '';
                    }
                    const tokenRe = /"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)'|attr\(\s*([a-zA-Z0-9_:-]+)\s*\)/gi;
                    let out = '';
                    let matched = false;
                    let m;
                    while ((m = tokenRe.exec(rawContent)) !== null) {
                        matched = true;
                        if (m[3]) {
                            out += srcEl?.getAttribute?.(m[3]) || '';
                        } else {
                            const strBody = m[1] !== undefined ? m[1] : (m[2] || '');
                            out += strBody.replace(/\\([0-9a-fA-F]{1,6})\s?|\\(.)/g, (_all, hex, ch) => {
                                if (hex) {
                                    const cp = parseInt(hex, 16);
                                    return Number.isFinite(cp) ? String.fromCodePoint(cp) : '';
                                }
                                if (ch === 'a' || ch === 'A') return '\n';
                                return ch || '';
                            });
                        }
                    }
                    return (matched ? out : rawContent.replace(/^["']|["']$/g, '')).slice(0, 80);
                }

                async function copyCuratedStyleToElement(cs, targetEl, budgetState, imgMaxDim = 240) {
                    for (const prop of CURATED_VISUAL_PROPS) {
                        let val = cs.getPropertyValue(prop);
                        if (!val) continue;
                        if (val === 'none' && SKIP_WHEN_NONE_PROPS.has(prop)) continue;
                        if (prop === 'opacity' && val === '1') continue;
                        if (prop === 'visibility' && val === 'visible') continue;
                        if (prop === 'background-color' && (val === 'rgba(0, 0, 0, 0)' || val === 'transparent')) continue;
                        if (prop === 'mix-blend-mode' && val === 'normal') continue;
                        if (/url\(/i.test(val)) {
                            val = await inlineAllCssUrls(val, budgetState, imgMaxDim);
                        }
                        targetEl.style.setProperty(prop, val);
                    }
                    // 若计算出的 position 是 fixed（部分主题用 fixed 定位局部遮罩），在 SVG 内转为 absolute 防止脱出卡片视口
                    if (cs.getPropertyValue('position') === 'fixed') {
                        targetEl.style.setProperty('position', 'absolute');
                    }
                }

                function fixBottomAnchoredAbsoluteOnClampedCard(cs, targetEl, isClampedParent, parentOrigHeight) {
                    if (!isClampedParent || !parentOrigHeight) return;
                    const pos = cs.getPropertyValue('position');
                    if (pos !== 'absolute' && pos !== 'fixed') return;
                    if (Math.abs(parseCssTranslateY(cs.getPropertyValue('transform'))) > 20) return;
                    const topPx = parseFloat(cs.getPropertyValue('top'));
                    const botPx = parseFloat(cs.getPropertyValue('bottom'));
                    const hPx = parseFloat(cs.getPropertyValue('height'));
                    if (Number.isFinite(topPx) && Number.isFinite(botPx) && topPx > parentOrigHeight * 0.45 && Math.abs(botPx) < 150) {
                        // 底部锚定挂件（如奶油花朵、圣诞祝福底栏）：清除计算像素 top，使其紧贴裁切后的卡片新底边
                        targetEl.style.setProperty('top', 'auto', 'important');
                    } else if (
                        Number.isFinite(topPx) && Number.isFinite(botPx)
                        && Math.abs(topPx) < 240 && Math.abs(botPx) < 150
                        && Number.isFinite(hPx) && hPx > parentOrigHeight * 0.70
                    ) {
                        // 贯穿整张消息卡的蕾丝花边/边框遮罩层（top: -15px; bottom: -25px）：解除死像素高度，随裁切后的卡片自动收拢底边花边！
                        targetEl.style.setProperty('height', 'auto', 'important');
                    }
                }

                async function materializePseudoNode(srcEl, cloneEl, pseudo, budgetState, isClampedCard, cardOrigH, isPriorityStructural = false) {
                    if (!isPriorityStructural && budgetState.nodeCount >= MAX_CAPTURE_NODES) return;
                    const pcs = window.getComputedStyle(srcEl, pseudo);
                    if (!pcs) return;
                    const rawContent = pcs.getPropertyValue('content');
                    if (!rawContent || rawContent === 'none' || rawContent === 'normal') return;
                    if (pcs.getPropertyValue('display') === 'none') return;

                    budgetState.nodeCount++;
                    const span = createXhtmlElement('span');
                    await copyCuratedStyleToElement(pcs, span, budgetState, 240);
                    const pPos = pcs.getPropertyValue('position');
                    if ((pPos === 'absolute' || pPos === 'fixed') && pcs.getPropertyValue('display') === 'inline') {
                        span.style.setProperty('display', 'block');
                    }
                    fixBottomAnchoredAbsoluteOnClampedCard(pcs, span, isClampedCard, cardOrigH);

                    if (rawContent === '""' || rawContent === "''") {
                        span.textContent = '';
                    } else if (/url\(/i.test(rawContent)) {
                        CSS_URL_TOKEN_RE.lastIndex = 0;
                        let m;
                        while ((m = CSS_URL_TOKEN_RE.exec(rawContent)) !== null) {
                            const u = (m[1] || m[2] || m[3] || '').trim();
                            if (!u) continue;
                            const inlined = await urlToInlinedDataUrl(u, budgetState, 240);
                            const img = createXhtmlElement('img');
                            img.setAttribute('src', inlined || TRANSPARENT_1PX_GIF);
                            img.style.cssText = 'display:inline-block;vertical-align:middle;max-width:100%;max-height:100%;';
                            span.appendChild(img);
                        }
                        const extraTxt = resolveCssPseudoContentText(rawContent.replace(CSS_URL_TOKEN_RE, ''), srcEl);
                        if (extraTxt) span.appendChild(document.createTextNode(extraTxt));
                    } else {
                        const resolvedTxt = resolveCssPseudoContentText(rawContent, srcEl);
                        const isFaPua = resolvedTxt.length <= 2 && /^[-]+$/.test(resolvedTxt);
                        if (isFaPua) {
                            const faKey = detectFaVectorKey(srcEl);
                            if (faKey) {
                                appendFaInlineSvgIcon(span, faKey, pcs);
                            } else {
                                span.textContent = '';
                            }
                        } else {
                            span.textContent = resolvedTxt;
                        }
                    }

                    if (pseudo === '::before') {
                        cloneEl.insertBefore(span, cloneEl.firstChild);
                    } else {
                        cloneEl.appendChild(span);
                    }
                }

                function cloneInlineSvgDecoration(svgSrc, budgetState) {
                    if (!svgSrc || budgetState.nodeCount >= MAX_CAPTURE_NODES) return null;
                    const tag = svgSrc.localName || svgSrc.tagName || 'svg';
                    const out = document.createElementNS(SVG_NS, tag);
                    budgetState.nodeCount++;
                    if (svgSrc.attributes) {
                        for (const attr of Array.from(svgSrc.attributes)) {
                            if (!attr || !attr.name || attr.name === 'xmlns' || attr.name.startsWith('on')) continue;
                            if (/href$/i.test(attr.name) && /^https?:\/\//i.test(attr.value || '')) continue;
                            out.setAttribute(attr.name, attr.value);
                        }
                    }
                    for (const child of Array.from(svgSrc.childNodes || [])) {
                        if (budgetState.nodeCount >= MAX_CAPTURE_NODES) break;
                        if (child.nodeType === Node.ELEMENT_NODE) {
                            const c = cloneInlineSvgDecoration(child, budgetState);
                            if (c) out.appendChild(c);
                        } else if (child.nodeType === Node.TEXT_NODE && child.nodeValue) {
                            out.appendChild(document.createTextNode(child.nodeValue));
                        }
                    }
                    return out;
                }

                // 对页面上已经加载完成的 <img>（如立绘头像、图床水墨分隔图）优先直接从内存像素转轻量 WebP，速度更快且免重复请求
                function tryFastInlineLoadedImgElement(imgEl, maxDim = 240) {
                    try {
                        if (!imgEl || !imgEl.complete || !(imgEl.naturalWidth > 0) || !(imgEl.naturalHeight > 0)) return '';
                        const sw = imgEl.naturalWidth;
                        const sh = imgEl.naturalHeight;
                        const ratio = Math.min(1, maxDim / Math.max(sw, sh));
                        const dw = Math.max(1, Math.round(sw * ratio));
                        const dh = Math.max(1, Math.round(sh * ratio));
                        const c = document.createElement('canvas');
                        if (!c || typeof c.getContext !== 'function') return '';
                        c.width = dw;
                        c.height = dh;
                        const cctx = c.getContext('2d');
                        if (!cctx || typeof cctx.drawImage !== 'function') return '';
                        cctx.imageSmoothingEnabled = true;
                        cctx.imageSmoothingQuality = 'high';
                        cctx.drawImage(imgEl, 0, 0, dw, dh);
                        const out = c.toDataURL('image/webp', 0.82);
                        if (out && out.startsWith('data:image/webp') && out.length > 64) return out;
                        const pngOut = c.toDataURL('image/png');
                        if (pngOut && pngOut.startsWith('data:image/png') && pngOut.length > 64) return pngOut;
                    } catch (_taintErr) { /* cross-origin without CORS falls back to urlToInlinedDataUrl */ }
                    return '';
                }

                // 在独立 SVG foreignObject 内还原酒馆常见 FontAwesome 图标（解决底栏 ☰ 🪄 🌙 ✈️ 与摘要栏 ✨ 🔍 因跨域图标字体隔离而不显示的问题）
                const FA_VECTOR_PATHS = {
                    bars: 'M3 6h18v2H3V6zm0 5h18v2H3v-2zm0 5h18v2H3v-2z',
                    wand: 'M14.5 2.5l1.2 2.6 2.6 1.2-2.6 1.2-1.2 2.6-1.2-2.6-2.6-1.2 2.6-1.2 1.2-2.6zm5 8l.8 1.7 1.7.8-1.7.8-.8 1.7-.8-1.7-1.7-.8 1.7-.8.8-1.7zM3.3 18.7l10.6-10.6 2 2L5.3 20.7l-2-2z',
                    plane: 'M2.01 21L23 12 2.01 3 2 10l15 2-15 2z',
                    moon: 'M12.3 4.9c.4-.2.6-.7.5-1.1s-.6-.8-1.1-.8c-4.9.1-8.7 4.1-8.7 9 0 5 4 9 9 9 3.8 0 7.1-2.4 8.4-5.9.2-.4 0-.9-.4-1.2-.4-.3-.9-.2-1.2.1-1 .9-2.3 1.4-3.7 1.4-3.1 0-5.7-2.5-5.7-5.7 0-2.1 1.1-4 2.9-4.8z',
                    sparkles: 'M12 2l2.1 5.9L20 10l-5.9 2.1L12 18l-2.1-5.9L4 10l5.9-2.1L12 2zm7 13l1.1 2.9L23 19l-2.9 1.1L19 23l-1.1-2.9L15 19l2.9-1.1L19 15z',
                    search: 'M15.5 14h-.79l-.28-.27A6.47 6.47 0 0016 9.5 6.5 6.5 0 109.5 16c1.61 0 3.09-.59 4.23-1.57l.27.28v.79l5 4.99L20.49 19l-4.99-5zm-6 0C7.01 14 5 11.99 5 9.5S7.01 5 9.5 5 14 7.01 14 9.5 11.99 14 9.5 14z',
                };

                function detectFaVectorKey(el) {
                    if (!el) return '';
                    const id = (el.id || '').toLowerCase();
                    const cls = (typeof el.className === 'string' ? el.className : '').toLowerCase();
                    if (id === 'options_button' || /fa-bars/.test(cls)) return 'bars';
                    if (id === 'extensionsmenubutton' || /fa-wand|fa-magic/.test(cls)) return 'wand';
                    if (id === 'send_but' || /fa-paper-plane/.test(cls)) return 'plane';
                    if (/fa-moon/.test(cls)) return 'moon';
                    if (/fa-sparkles|fa-star|fa-auto/.test(cls)) return 'sparkles';
                    if (/fa-magnifying-glass|fa-search/.test(cls)) return 'search';
                    return '';
                }

                function appendFaInlineSvgIcon(targetEl, faKey, cs) {
                    const d = FA_VECTOR_PATHS[faKey];
                    if (!d || !targetEl) return false;
                    const bgImg = cs ? cs.getPropertyValue('background-image') : 'none';
                    const maskImg = cs ? (cs.getPropertyValue('mask-image') || cs.getPropertyValue('-webkit-mask-image')) : 'none';
                    if ((bgImg && bgImg !== 'none' && /url\(/i.test(bgImg)) || (maskImg && maskImg !== 'none' && /url\(/i.test(maskImg))) {
                        return false; // 主题已用自定义图片替换该图标，保留主题原图！
                    }
                    const fSize = Math.max(12, Math.min(24, Math.round(parseFloat(cs?.getPropertyValue('font-size')) || 16)));
                    const svg = document.createElementNS(SVG_NS, 'svg');
                    svg.setAttribute('viewBox', '0 0 24 24');
                    svg.setAttribute('width', String(fSize));
                    svg.setAttribute('height', String(fSize));
                    svg.setAttribute('style', 'display:inline-block;vertical-align:middle;flex-shrink:0;');
                    const path = document.createElementNS(SVG_NS, 'path');
                    path.setAttribute('fill', (cs && cs.getPropertyValue('color')) || 'currentColor');
                    path.setAttribute('d', d);
                    svg.appendChild(path);
                    targetEl.appendChild(svg);
                    return true;
                }

                async function cloneSubtreeWithBudget(srcNode, budgetState, clampOpts = null, insideMesText = false) {
                    if (!srcNode || budgetState.nodeCount >= MAX_CAPTURE_NODES) return null;

                    if (srcNode.nodeType === Node.TEXT_NODE) {
                        const raw = srcNode.nodeValue || '';
                        if (!raw.trim()) return null;
                        if (insideMesText) {
                            if (budgetState.textChars >= MAX_CAPTURE_TEXT_CHARS) return null;
                            const remain = MAX_CAPTURE_TEXT_CHARS - budgetState.textChars;
                            const sliced = raw.length > remain ? `${raw.slice(0, remain)}…` : raw;
                            budgetState.textChars += sliced.length;
                            return document.createTextNode(sliced);
                        }
                        return document.createTextNode(raw.slice(0, 90));
                    }

                    if (srcNode.nodeType !== Node.ELEMENT_NODE) return null;
                    const tagName = srcNode.tagName ? srcNode.tagName.toUpperCase() : '';
                    if (SKIP_CLONE_TAGS.has(tagName)) return null;
                    if (srcNode.id === 'theme-manager-panel') return null;
                    const clsStr = typeof srcNode.className === 'string' ? srcNode.className : '';
                    if (clsStr && SKIP_CLONE_CLASS_RE.test(clsStr)) return null;

                    if (srcNode.namespaceURI === SVG_NS) {
                        return cloneInlineSvgDecoration(srcNode, budgetState);
                    }

                    const cs = window.getComputedStyle(srcNode);
                    if (cs.display === 'none') return null;

                    budgetState.nodeCount++;
                    const isThisMesText = insideMesText || Boolean(srcNode.classList?.contains('mes_text'));
                    const isStructuralDecorHost = /\b(?:mes|mes_block|mesAvatarWrapper|avatar|ch_name|name_text|mes_text)\b/.test(clsStr);

                    const mappedTag = (tagName === 'CANVAS' || tagName === 'DETAILS' || tagName === 'SUMMARY' || tagName === 'BUTTON')
                        ? 'div'
                        : tagName.toLowerCase();
                    const cloneEl = createXhtmlElement(mappedTag);
                    if (tagName === 'IMG') {
                        const rawSrc = srcNode.currentSrc || srcNode.getAttribute('src') || '';
                        const fastSrc = tryFastInlineLoadedImgElement(srcNode, 260);
                        const dataSrc = fastSrc || (rawSrc ? await urlToInlinedDataUrl(rawSrc, budgetState, 260) : TRANSPARENT_1PX_GIF);
                        cloneEl.setAttribute('src', dataSrc || TRANSPARENT_1PX_GIF);
                        cloneEl.setAttribute('alt', '');
                    }

                    await copyCuratedStyleToElement(cs, cloneEl, budgetState, 240);

                    const isClampedAncestor = Boolean(clampOpts?.autoHeightAncestors?.has(srcNode));
                    const parentIsClamped = Boolean(srcNode.parentElement && clampOpts?.autoHeightAncestors?.has(srcNode.parentElement));
                    if (parentIsClamped) {
                        fixBottomAnchoredAbsoluteOnClampedCard(cs, cloneEl, true, clampOpts.origMesHeight);
                    }

                    if (clampOpts) {
                        if (isClampedAncestor) {
                            cloneEl.style.setProperty('height', 'auto', 'important');
                            cloneEl.style.setProperty('min-height', '0px', 'important');
                            cloneEl.style.setProperty('max-height', 'none', 'important');
                        }
                        if (clampOpts.clampTextEl === srcNode) {
                            cloneEl.style.setProperty('height', 'auto', 'important');
                            cloneEl.style.setProperty('max-height', `${clampOpts.clampTextMaxH}px`, 'important');
                            cloneEl.style.setProperty('padding-bottom', '0px', 'important');
                            cloneEl.style.setProperty('overflow', 'hidden', 'important');
                        }
                    }

                    if (!VOID_HTML_TAGS.has(tagName)) {
                        await materializePseudoNode(srcNode, cloneEl, '::before', budgetState, isClampedAncestor, clampOpts?.origMesHeight, isStructuralDecorHost);
                        // 预留少量节点名额给外层 ::after（如消息框底部的圣诞铃铛横幅），防止被深层正文 span 挤掉
                        const childSoftCap = insideMesText ? (MAX_CAPTURE_NODES - 14) : (MAX_CAPTURE_NODES - 6);
                        const isClosedDetails = tagName === 'DETAILS' && !(typeof srcNode.hasAttribute === 'function' && srcNode.hasAttribute('open')) && !srcNode.open;
                        for (const child of Array.from(srcNode.childNodes)) {
                            if (budgetState.nodeCount >= childSoftCap) break;
                            if (isClosedDetails) {
                                const cTag = child.nodeType === Node.ELEMENT_NODE && child.tagName ? child.tagName.toUpperCase() : '';
                                if (cTag !== 'SUMMARY') continue;
                            }
                            if (isThisMesText && budgetState.textChars >= MAX_CAPTURE_TEXT_CHARS) break;
                            const clonedChild = await cloneSubtreeWithBudget(child, budgetState, clampOpts, isThisMesText);
                            if (clonedChild) cloneEl.appendChild(clonedChild);
                        }
                        await materializePseudoNode(srcNode, cloneEl, '::after', budgetState, isClampedAncestor, clampOpts?.origMesHeight, isStructuralDecorHost);
                    }

                    return cloneEl;
                }

                // 精准测量消息卡与底部用户输入框因 margin-top 或负向 top/bottom/translateY 探出外框的蕾丝/蛋糕/猫耳顶饰高度，防止装饰元素被裁切且绝不与内边距重复累加！
                function parseCssTranslateY(transformStr) {
                    if (!transformStr || transformStr === 'none') return 0;
                    const m2d = transformStr.match(/^matrix\(([^)]+)\)/i);
                    if (m2d) {
                        const nums = m2d[1].split(',').map(s => parseFloat(s.trim()));
                        return nums.length >= 6 && Number.isFinite(nums[5]) ? nums[5] : 0;
                    }
                    const mTy = transformStr.match(/translateY\(\s*(-?\d+(?:\.\d+)?)px\s*\)/i);
                    if (mTy) return parseFloat(mTy[1]) || 0;
                    const mT2 = transformStr.match(/translate(?:3d)?\(\s*-?\d+(?:\.\d+)?px\s*,\s*(-?\d+(?:\.\d+)?)px/i);
                    return mT2 ? (parseFloat(mT2[1]) || 0) : 0;
                }

                function parseCssTranslateX(transformStr) {
                    if (!transformStr || transformStr === 'none') return 0;
                    const m2d = transformStr.match(/^matrix\(([^)]+)\)/i);
                    if (m2d) {
                        const nums = m2d[1].split(',').map(s => parseFloat(s.trim()));
                        return nums.length >= 6 && Number.isFinite(nums[4]) ? nums[4] : 0;
                    }
                    const mTx = transformStr.match(/translateX\(\s*(-?\d+(?:\.\d+)?)px\s*\)/i);
                    if (mTx) return parseFloat(mTx[1]) || 0;
                    const mT2 = transformStr.match(/translate(?:3d)?\(\s*(-?\d+(?:\.\d+)?)px/i);
                    return mT2 ? (parseFloat(mT2[1]) || 0) : 0;
                }

                function elementHasOwnVisualBox(cs) {
                    if (!cs) return false;
                    const bgCol = cs.getPropertyValue('background-color');
                    if (bgCol && bgCol !== 'rgba(0, 0, 0, 0)' && bgCol !== 'transparent') return true;
                    const bgImg = cs.getPropertyValue('background-image');
                    if (bgImg && bgImg !== 'none') return true;
                    const bImg = cs.getPropertyValue('border-image-source');
                    if (bImg && bImg !== 'none') return true;
                    const bs = cs.getPropertyValue('box-shadow');
                    if (bs && bs !== 'none') return true;
                    for (const side of ['top', 'right', 'bottom', 'left']) {
                        const st = cs.getPropertyValue(`border-${side}-style`);
                        const w = parseFloat(cs.getPropertyValue(`border-${side}-width`)) || 0;
                        if (st && st !== 'none' && w > 0.4) return true;
                    }
                    return false;
                }

                function measureElementVerticalOutsets(rootEl, maxTop = 250, maxBottom = 130) {
                    if (!rootEl) return { topOutset: 0, bottomOutset: 0 };
                    const rootCs = window.getComputedStyle(rootEl);
                    const rootRect = typeof rootEl.getBoundingClientRect === 'function'
                        ? rootEl.getBoundingClientRect()
                        : { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 };
                    const rootH = rootRect.height || 0;

                    // 绝不把单纯用于在手机长屏上居中卡片的空 margin-top / margin-bottom 当成装饰高度！仅统计真实探出卡片边界的子节点与伪元素！
                    let rawProtrudeTop = 0;
                    let rawProtrudeBottom = 0;

                    const checkHosts = [];
                    const walkVisibleUnclipped = (el, depth) => {
                        if (!el || checkHosts.length >= 64 || depth > 6) return;
                        const cs = el === rootEl ? rootCs : window.getComputedStyle(el);
                        if (!cs || cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity || '1') < 0.03) return;
                        if (el !== rootEl && cs.position === 'fixed') return;

                        const r = el === rootEl
                            ? rootRect
                            : (typeof el.getBoundingClientRect === 'function' ? el.getBoundingClientRect() : { top: rootRect.top, bottom: rootRect.bottom, width: 0, height: 0 });
                        if (el !== rootEl && r.width > 0 && r.height > 0 && rootRect.width > 0 && rootH > 0) {
                            const topDiff = rootRect.top - r.top;
                            const botDiff = r.bottom - rootRect.bottom;
                            if (topDiff > 1 && topDiff <= maxTop + 40) {
                                rawProtrudeTop = Math.max(rawProtrudeTop, topDiff);
                            }
                            if (botDiff > 1 && botDiff <= maxBottom + 40) {
                                rawProtrudeBottom = Math.max(rawProtrudeBottom, botDiff);
                            }
                        }
                        checkHosts.push({ el, cs, rect: r });

                        const ovY = cs.getPropertyValue('overflow-y') || cs.getPropertyValue('overflow') || '';
                        const clipsChildren = el !== rootEl && (ovY === 'hidden' || ovY === 'clip');
                        if (!clipsChildren && el.children) {
                            for (const ch of Array.from(el.children)) {
                                if (checkHosts.length >= 64) break;
                                const tag = ch.tagName ? ch.tagName.toUpperCase() : '';
                                if (SKIP_CLONE_TAGS.has(tag)) continue;
                                const clsStr = typeof ch.className === 'string' ? ch.className : '';
                                if (clsStr && SKIP_CLONE_CLASS_RE.test(clsStr)) continue;
                                walkVisibleUnclipped(ch, depth + 1);
                            }
                        }
                    };
                    walkVisibleUnclipped(rootEl, 0);

                    for (const { el: host, cs: hostCs, rect: hostRect } of checkHosts) {
                        for (const ps of ['::before', '::after']) {
                            const pcs = window.getComputedStyle(host, ps);
                            if (!pcs) continue;
                            const rawC = pcs.getPropertyValue('content');
                            if (!rawC || rawC === 'none' || rawC === 'normal' || pcs.getPropertyValue('display') === 'none') continue;
                            if (pcs.getPropertyValue('visibility') === 'hidden' || parseFloat(pcs.getPropertyValue('opacity') || '1') < 0.03) continue;
                            const pPos = pcs.getPropertyValue('position');
                            if (pPos === 'fixed') continue;

                            const tPx = parseFloat(pcs.getPropertyValue('top'));
                            const bPx = parseFloat(pcs.getPropertyValue('bottom'));
                            const mtPx = parseFloat(pcs.getPropertyValue('margin-top'));
                            const mbPx = parseFloat(pcs.getPropertyValue('margin-bottom'));
                            const pH = Math.max(0, parseFloat(pcs.getPropertyValue('height')) || 0);
                            const tyPx = parseCssTranslateY(pcs.getPropertyValue('transform'));

                            if (pPos === 'absolute') {
                                // 找到真实的 CSS 定位参照祖先（跳过 static 父节点），并将 top + marginTop + translateY 相加后再判断是否探出顶边（完美兼容 top:50% + translate(-50%,-50%) 居中外框，绝不误判为 200px 顶部空白！）
                                let refEl = host;
                                let refCs = hostCs;
                                while (refEl && refEl !== rootEl && refCs && (refCs.getPropertyValue('position') || 'static') === 'static') {
                                    refEl = refEl.parentElement;
                                    refCs = refEl ? window.getComputedStyle(refEl) : null;
                                }
                                const refRect = (refEl && refEl !== rootEl && typeof refEl.getBoundingClientRect === 'function')
                                    ? refEl.getBoundingClientRect()
                                    : rootRect;
                                const refOffTop = (rootH > 0 && refRect.height > 0) ? (refRect.top - rootRect.top) : 0;
                                const refH = refRect.height || rootH || 0;

                                let boxTopInRef = 0;
                                let boxBotInRef = 0;
                                if (Number.isFinite(tPx)) {
                                    boxTopInRef = tPx + (Number.isFinite(mtPx) ? mtPx : 0) + tyPx;
                                    if (pH > 0 || !Number.isFinite(bPx)) {
                                        boxBotInRef = boxTopInRef + pH;
                                    } else {
                                        boxBotInRef = refH - bPx - (Number.isFinite(mbPx) ? mbPx : 0) + tyPx;
                                    }
                                } else if (Number.isFinite(bPx)) {
                                    boxBotInRef = refH - bPx - (Number.isFinite(mbPx) ? mbPx : 0) + tyPx;
                                    boxTopInRef = boxBotInRef - pH;
                                } else {
                                    boxTopInRef = (Number.isFinite(mtPx) ? mtPx : 0) + tyPx;
                                    boxBotInRef = boxTopInRef + pH;
                                }

                                const boxTopInRoot = refOffTop + boxTopInRef;
                                const boxBotInRoot = refOffTop + boxBotInRef;
                                if (boxTopInRoot < -1) {
                                    rawProtrudeTop = Math.max(rawProtrudeTop, -boxTopInRoot);
                                }
                                if (rootH > 0 && boxBotInRoot > rootH + 1) {
                                    rawProtrudeBottom = Math.max(rawProtrudeBottom, boxBotInRoot - rootH);
                                }
                            } else if (pPos === 'relative') {
                                const hostOffTop = (rootH > 0 && hostRect.height > 0) ? (hostRect.top - rootRect.top) : 0;
                                const relY = (Number.isFinite(tPx) ? tPx : (Number.isFinite(bPx) ? -bPx : 0))
                                    + Math.min(0, Number.isFinite(mtPx) ? mtPx : 0) + tyPx;
                                const boxTopInRoot = hostOffTop + relY;
                                if (boxTopInRoot < -1) {
                                    rawProtrudeTop = Math.max(rawProtrudeTop, -boxTopInRoot);
                                }
                            }
                        }
                    }

                    let topOutset = 0;
                    if (rawProtrudeTop > 1) {
                        const rootMt = Math.round(parseFloat(rootCs.marginTop) || 0);
                        const paddedTop = Math.round(rawProtrudeTop);
                        topOutset = (rootMt >= rawProtrudeTop && rootMt <= rawProtrudeTop + 14)
                            ? Math.min(maxTop, rootMt)
                            : Math.min(maxTop, paddedTop);
                    }
                    let bottomOutset = 0;
                    if (rawProtrudeBottom > 1) {
                        const rootMb = Math.round(parseFloat(rootCs.marginBottom) || 0);
                        const paddedBot = Math.round(rawProtrudeBottom);
                        bottomOutset = (rootMb >= rawProtrudeBottom && rootMb <= rawProtrudeBottom + 14)
                            ? Math.min(maxBottom, rootMb)
                            : Math.min(maxBottom, paddedBot);
                    }
                    return { topOutset, bottomOutset };
                }

                // 精准测量消息卡片或输入框的「真实可见主体横向宽度」，解决外层 .mes 全宽透明而内层 .mes_block 仅 260~360px 居中时周围背景留白过多的问题
                function measureVisualHorizontalBounds(rootEl, fallbackW) {
                    if (!rootEl || typeof rootEl.getBoundingClientRect !== 'function') {
                        return { width: fallbackW, centerShiftX: 0 };
                    }
                    const rawRootR = rootEl.getBoundingClientRect();
                    const rootRect = (rawRootR.width >= 60 && rawRootR.height >= 20) ? rawRootR : getEffectiveMesRect(rootEl);
                    const fullW = Math.round(rootRect.width || fallbackW);
                    if (fullW < 180) return { width: fallbackW, centerShiftX: 0 };

                    const rootCs = window.getComputedStyle(rootEl);
                    if (elementHasOwnVisualBox(rootCs)) {
                        return { width: fullW, centerShiftX: 0 };
                    }

                    let minL = Infinity;
                    let maxR = -Infinity;
                    const expandPseudoX = (host, hostRect) => {
                        for (const ps of ['::before', '::after']) {
                            const pcs = window.getComputedStyle(host, ps);
                            if (!pcs) continue;
                            const rawC = pcs.getPropertyValue('content');
                            if (!rawC || rawC === 'none' || rawC === 'normal' || pcs.getPropertyValue('display') === 'none') continue;
                            if (pcs.getPropertyValue('position') === 'fixed') continue;
                            const pW = parseFloat(pcs.getPropertyValue('width')) || 0;
                            if (pW < 24) continue;
                            const lPx = parseFloat(pcs.getPropertyValue('left'));
                            const mlPx = parseFloat(pcs.getPropertyValue('margin-left')) || 0;
                            const txPx = parseCssTranslateX(pcs.getPropertyValue('transform'));
                            if (Number.isFinite(lPx)) {
                                const boxL = hostRect.left + lPx + mlPx + txPx;
                                minL = Math.min(minL, boxL);
                                maxR = Math.max(maxR, boxL + pW);
                            } else {
                                minL = Math.min(minL, hostRect.left);
                                maxR = Math.max(maxR, Math.min(rootRect.right, hostRect.left + pW));
                            }
                        }
                    };

                    const collectPaintedBounds = (el, depth) => {
                        if (!el || depth > 3) return;
                        const cs = el === rootEl ? rootCs : window.getComputedStyle(el);
                        if (!cs || cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity || '1') < 0.03) return;
                        if (el !== rootEl && cs.position === 'fixed') return;
                        const r = el === rootEl ? rootRect : (typeof el.getBoundingClientRect === 'function' ? el.getBoundingClientRect() : null);
                        if (!r || r.width < 8 || r.height < 4) return;
                        expandPseudoX(el, r);

                        if (el !== rootEl && (elementHasOwnVisualBox(cs) || !el.children || el.children.length === 0)) {
                            minL = Math.min(minL, r.left);
                            maxR = Math.max(maxR, r.right);
                            return;
                        }
                        if (el.children && el.children.length > 0) {
                            for (const ch of Array.from(el.children)) {
                                const tag = ch.tagName ? ch.tagName.toUpperCase() : '';
                                if (SKIP_CLONE_TAGS.has(tag)) continue;
                                const clsStr = typeof ch.className === 'string' ? ch.className : '';
                                if (clsStr && SKIP_CLONE_CLASS_RE.test(clsStr)) continue;
                                collectPaintedBounds(ch, depth + 1);
                            }
                        } else if (el !== rootEl) {
                            minL = Math.min(minL, r.left);
                            maxR = Math.max(maxR, r.right);
                        }
                    };
                    collectPaintedBounds(rootEl, 0);

                    if (!Number.isFinite(minL) || !Number.isFinite(maxR) || maxR <= minL) {
                        return { width: fullW, centerShiftX: 0 };
                    }
                    const clampedL = Math.max(rootRect.left - 30, minL);
                    const clampedR = Math.min(rootRect.right + 30, maxR);
                    const visW = Math.round(clampedR - clampedL);
                    if (visW >= 175 && visW < fullW - 18) {
                        const shiftX = ((clampedL + clampedR) / 2) - (rootRect.left + rootRect.width / 2);
                        return { width: visW, centerShiftX: Math.round(shiftX) };
                    }
                    return { width: fullW, centerShiftX: 0 };
                }

                // 识别 .mes_text 顶部内嵌的正则状态栏/立绘报头/花纹分隔线高度，避免被正文行数裁切误伤
                function measureDecorHeaderInsideMesText(mesTextEl, maxCap = 300) {
                    if (!mesTextEl || !mesTextEl.children || typeof mesTextEl.getBoundingClientRect !== 'function') return 0;
                    const baseRect = mesTextEl.getBoundingClientRect();
                    if (!baseRect || baseRect.height <= 0) return 0;
                    let decorBottom = baseRect.top;
                    for (const ch of Array.from(mesTextEl.children)) {
                        const tag = ch.tagName ? ch.tagName.toUpperCase() : '';
                        if (tag === 'BR' || tag === 'HR') continue;
                        const cs = window.getComputedStyle(ch);
                        if (!cs || cs.display === 'none' || cs.visibility === 'hidden') continue;
                        const hasRichMedia = tag === 'DETAILS' || tag === 'TABLE' || tag === 'SVG' || tag === 'IMG'
                            || (typeof ch.querySelector === 'function' && Boolean(ch.querySelector('img, svg, table, details')))
                            || elementHasOwnVisualBox(cs);
                        if (tag === 'P' && !hasRichMedia) {
                            break;
                        }
                        if (hasRichMedia && typeof ch.getBoundingClientRect === 'function') {
                            const cr = ch.getBoundingClientRect();
                            if (cr.bottom > decorBottom && (cr.bottom - baseRect.top) <= maxCap) {
                                decorBottom = cr.bottom;
                            } else {
                                break;
                            }
                        } else {
                            break;
                        }
                    }
                    return Math.max(0, Math.min(maxCap, Math.round(decorBottom - baseRect.top)));
                }

                // 专门克隆底部用户输入框区域 (#form_sheld / #send_form)，完整保留猫耳草莓拱门伪元素、用户头像、输入胶囊占位词（如我总是泪眼萌萌）与两侧月亮/蛋糕挂件图标
                const SEND_FORM_SKIP_IDS = new Set(['options', 'extensionsMenu', 'qr--bar', 'attachFile', 'dialogue_del_mes', 'movingDivs', 'typing_indicator']);
                const SEND_FORM_SKIP_CLASS_RE = /\b(?:qr--buttons|qr--bar|options-content|extensionsMenu)\b/;

                async function cloneSendFormSubtree(srcNode, sendBudget, imgBudgetState, isRootNode = false) {
                    if (!srcNode || sendBudget.count >= 48) return null;
                    if (srcNode.nodeType === Node.TEXT_NODE) {
                        const raw = (srcNode.nodeValue || '').trim();
                        return raw ? document.createTextNode(raw.slice(0, 48)) : null;
                    }
                    if (srcNode.nodeType !== Node.ELEMENT_NODE) return null;

                    const tagName = srcNode.tagName ? srcNode.tagName.toUpperCase() : '';
                    if (tagName === 'SCRIPT' || tagName === 'STYLE' || tagName === 'IFRAME' || tagName === 'SELECT') return null;
                    if (tagName === 'INPUT' && (srcNode.getAttribute('type') || '').toLowerCase() === 'file') return null;
                    if (srcNode.id && SEND_FORM_SKIP_IDS.has(srcNode.id)) return null;
                    const clsStr = typeof srcNode.className === 'string' ? srcNode.className : '';
                    if (clsStr && SEND_FORM_SKIP_CLASS_RE.test(clsStr)) return null;

                    if (srcNode.namespaceURI === SVG_NS) {
                        return cloneInlineSvgDecoration(srcNode, imgBudgetState);
                    }

                    const cs = window.getComputedStyle(srcNode);
                    if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity || '1') < 0.03) return null;

                    sendBudget.count++;

                    // 将 <textarea id="send_textarea"> 或文本 <input> 转为高保真居中胶囊 div，完整还原输入框花边与可爱占位文案！
                    if (tagName === 'TEXTAREA' || tagName === 'INPUT') {
                        const box = createXhtmlElement('div');
                        await copyCuratedStyleToElement(cs, box, imgBudgetState, 200);
                        const valStr = (srcNode.value || '').trim();
                        const phStr = (srcNode.getAttribute('placeholder') || '').trim();
                        let showStr = (valStr || phStr).slice(0, 38);
                        box.style.setProperty('display', 'flex', 'important');
                        box.style.setProperty('align-items', 'center', 'important');
                        if (cs.textAlign === 'center') {
                            box.style.setProperty('justify-content', 'center', 'important');
                        }
                        box.style.setProperty('overflow', 'hidden', 'important');
                        box.style.setProperty('white-space', 'nowrap', 'important');
                        box.style.setProperty('text-overflow', 'ellipsis', 'important');
                        if (!valStr && phStr) {
                            // 检查主题是否用 ::placeholder 透明化 + 父容器 ::before/::after 自定义了输入占位词（如「使我思君…」），避免出现双层重叠文字！
                            let nativePhHidden = false;
                            try {
                                const phCs = window.getComputedStyle(srcNode, '::placeholder');
                                if (phCs) {
                                    const phCol = (phCs.getPropertyValue('color') || '').trim();
                                    const phOp = parseFloat(phCs.getPropertyValue('opacity') || '1');
                                    const phFs = parseFloat(phCs.getPropertyValue('font-size') || '14');
                                    const phVis = phCs.getPropertyValue('visibility');
                                    const phColAlphaZero = phCol === 'transparent' || /^rgba\(\s*\d+\s*,\s*\d+\s*,\s*\d+\s*,\s*0(?:\.0+)?\s*\)$/i.test(phCol);
                                    let ancestorHasPseudoText = false;
                                    let pCur = srcNode.parentElement;
                                    for (let step = 0; pCur && step < 4; step++, pCur = pCur.parentElement) {
                                        for (const ps of ['::before', '::after']) {
                                            const apcs = window.getComputedStyle(pCur, ps);
                                            const ac = apcs ? apcs.getPropertyValue('content') : '';
                                            const atxt = resolveCssPseudoContentText(ac, pCur).trim();
                                            if (atxt && atxt.length >= 2 && !/^[-]+$/.test(atxt) && apcs.getPropertyValue('display') !== 'none') {
                                                ancestorHasPseudoText = true;
                                            }
                                        }
                                    }
                                    if (phOp < 0.06 || phFs < 2 || phVis === 'hidden' || ancestorHasPseudoText || (phColAlphaZero && phCol !== '')) {
                                        // 注意：仅在真浏览器显式设了透明/隐藏或父级已有自定义伪元素文案时隐藏原生 placeholder；测试环境 phCs 为空对象时正常保留！
                                        if (phOp < 0.06 || phFs < 2 || phVis === 'hidden' || ancestorHasPseudoText) {
                                            nativePhHidden = true;
                                        } else if (phColAlphaZero) {
                                            nativePhHidden = true;
                                        }
                                    }
                                    if (!nativePhHidden) {
                                        if (phCol && !phColAlphaZero) {
                                            box.style.setProperty('color', phCol, 'important');
                                        } else {
                                            box.style.setProperty('opacity', '0.72');
                                        }
                                    }
                                } else {
                                    box.style.setProperty('opacity', '0.72');
                                }
                            } catch (_pe) {
                                box.style.setProperty('opacity', '0.72');
                            }
                            if (nativePhHidden) {
                                showStr = '';
                            }
                        }
                        if (showStr) {
                            const txtSpan = createXhtmlElement('span');
                            txtSpan.style.cssText = 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:100%;';
                            txtSpan.appendChild(document.createTextNode(showStr));
                            box.appendChild(txtSpan);
                        }
                        return box;
                    }

                    // 保留 #form_sheld / #send_form 内的装饰图标按钮（转为 div 以防浏览器默认 button 样式干扰）
                    const outTag = (tagName === 'BUTTON' || tagName === 'CANVAS' || tagName === 'FORM') ? 'div' : tagName.toLowerCase();
                    const cloneEl = createXhtmlElement(outTag);
                    if (tagName === 'IMG') {
                        const rawSrc = srcNode.currentSrc || srcNode.getAttribute('src') || '';
                        const fastSrc = tryFastInlineLoadedImgElement(srcNode, 180);
                        const dataSrc = fastSrc || (rawSrc ? await urlToInlinedDataUrl(rawSrc, imgBudgetState, 180) : TRANSPARENT_1PX_GIF);
                        cloneEl.setAttribute('src', dataSrc || TRANSPARENT_1PX_GIF);
                        cloneEl.setAttribute('alt', '');
                    }

                    await copyCuratedStyleToElement(cs, cloneEl, imgBudgetState, 220);
                    if (!isRootNode && (srcNode.id === 'send_form' || srcNode.id === 'nonQRFormItems')) {
                        cloneEl.style.setProperty('max-width', '100%', 'important');
                        cloneEl.style.setProperty('box-sizing', 'border-box', 'important');
                    }

                    if (!VOID_HTML_TAGS.has(tagName)) {
                        await materializePseudoNode(srcNode, cloneEl, '::before', imgBudgetState, false, 0, true);
                        for (const child of Array.from(srcNode.childNodes || [])) {
                            if (sendBudget.count >= 48) break;
                            const c = await cloneSendFormSubtree(child, sendBudget, imgBudgetState, false);
                            if (c) cloneEl.appendChild(c);
                        }
                        await materializePseudoNode(srcNode, cloneEl, '::after', imgBudgetState, false, 0, true);
                        if (cloneEl.childNodes.length === 0) {
                            const faKey = detectFaVectorKey(srcNode);
                            if (faKey) appendFaInlineSvgIcon(cloneEl, faKey, cs);
                        }
                    }
                    return cloneEl;
                }

                // 关键修复：兼容将 .mes[is_user="false"] 设为 display: contents 或外框高度塌陷的复杂古风/图床美化（如子不语1.0），通过聚合可见子块计算真实包围盒！
                function getEffectiveMesRect(mes) {
                    const fallbackVw = Math.max(280, window.innerWidth || document.documentElement.clientWidth || 390);
                    if (!mes || typeof mes.getBoundingClientRect !== 'function') {
                        return { left: 10, top: 100, right: fallbackVw - 10, bottom: 360, width: fallbackVw - 20, height: 260 };
                    }
                    const baseR = mes.getBoundingClientRect();
                    let minL = (baseR.width > 8 && baseR.height > 8) ? baseR.left : Infinity;
                    let minT = (baseR.width > 8 && baseR.height > 8) ? baseR.top : Infinity;
                    let maxR = (baseR.width > 8 && baseR.height > 8) ? baseR.right : -Infinity;
                    let maxB = (baseR.width > 8 && baseR.height > 8) ? baseR.bottom : -Infinity;

                    const mergeChildRect = (sub) => {
                        if (!sub || typeof sub.getBoundingClientRect !== 'function') return;
                        const scs = window.getComputedStyle(sub);
                        if (!scs || scs.display === 'none' || scs.visibility === 'hidden' || scs.position === 'fixed') return;
                        const sr = sub.getBoundingClientRect();
                        if (sr.width >= 16 && sr.height >= 10) {
                            minL = Math.min(minL, sr.left);
                            minT = Math.min(minT, sr.top);
                            maxR = Math.max(maxR, sr.right);
                            maxB = Math.max(maxB, sr.bottom);
                        }
                    };

                    if (mes.children) {
                        for (const ch of Array.from(mes.children)) {
                            mergeChildRect(ch);
                        }
                    }
                    if (typeof mes.querySelectorAll === 'function' && (!Number.isFinite(minT) || (maxB - minT) < 40)) {
                        const deepSubs = mes.querySelectorAll('.mes_block, .mesAvatarWrapper, .avatar, .ch_name, .mes_text');
                        for (const ds of Array.from(deepSubs)) {
                            mergeChildRect(ds);
                        }
                    }

                    if (!Number.isFinite(minL) || !Number.isFinite(minT) || maxR <= minL || maxB <= minT) {
                        return baseR;
                    }
                    return {
                        left: minL,
                        top: minT,
                        right: maxR,
                        bottom: maxB,
                        width: maxR - minL,
                        height: maxB - minT,
                    };
                }

                function getVisibleChatViewportBounds() {
                    const vh = Math.max(360, window.innerHeight || document.documentElement.clientHeight || 800);
                    const vw = Math.max(280, window.innerWidth || document.documentElement.clientWidth || 390);
                    const topBarEl = document.getElementById('top-bar') || document.getElementById('top-settings-holder');
                    let viewTop = 42;
                    if (topBarEl && typeof topBarEl.getBoundingClientRect === 'function') {
                        const tr = topBarEl.getBoundingClientRect();
                        if (tr.height > 0 && tr.bottom > 0 && tr.bottom < 140) {
                            viewTop = Math.round(tr.bottom);
                        }
                    }
                    const sfEl = document.getElementById('form_sheld') || document.getElementById('send_form');
                    let viewBottom = vh - 52;
                    if (sfEl && typeof sfEl.getBoundingClientRect === 'function') {
                        const sr = sfEl.getBoundingClientRect();
                        if (sr.height > 0 && sr.top > viewTop + 120 && sr.top <= vh + 20) {
                            viewBottom = Math.round(sr.top);
                        }
                    }
                    return { viewTop, viewBottom: Math.max(viewTop + 140, viewBottom), vh, vw };
                }

                // 穿透顶层设置抽屉与预览弹窗（elementsFromPoint 射线采样），直接命中屏幕正中央用户实际看到的 .mes 楼层！
                function countScreenRaycastHitsPerMes(viewTop, viewBottom, vw) {
                    const hitMap = new Map();
                    if (typeof document.elementsFromPoint !== 'function') return hitMap;
                    const chatEl = document.getElementById('chat');
                    if (!chatEl) return hitMap;
                    const spanY = Math.max(80, viewBottom - viewTop);
                    const xCols = [Math.round(vw * 0.5), Math.round(vw * 0.28), Math.round(vw * 0.72)];
                    const yFracs = [0.16, 0.28, 0.40, 0.52, 0.64, 0.76, 0.88];
                    for (const yf of yFracs) {
                        const py = Math.round(viewTop + spanY * yf);
                        // 屏幕正中央区域的权重更高，确保刚滚出屏幕顶边只剩几像素尾巴的上一层（如 #504 底边）绝不抢走主画面（#505）！
                        const weight = (yf >= 0.24 && yf <= 0.78) ? 3 : 1.5;
                        for (const px of xCols) {
                            try {
                                const stack = document.elementsFromPoint(px, py) || [];
                                for (const node of stack) {
                                    if (!node || typeof node.closest !== 'function') continue;
                                    const hitMes = node.closest('#chat .mes');
                                    if (hitMes && chatEl.contains(hitMes)) {
                                        hitMap.set(hitMes, (hitMap.get(hitMes) || 0) + weight);
                                        break;
                                    }
                                }
                            } catch (_e) { /* ignore out-of-viewport coords */ }
                        }
                    }
                    return hitMap;
                }

                function scoreMessageDecorRichness(mes) {
                    if (!mes) return 0;
                    let bonus = 0;
                    try {
                        for (const ps of ['::before', '::after']) {
                            const pcs = window.getComputedStyle(mes, ps);
                            const rawC = pcs ? pcs.getPropertyValue('content') : '';
                            if (rawC && rawC !== 'none' && rawC !== 'normal' && pcs.getPropertyValue('display') !== 'none') {
                                bonus += 65;
                            }
                        }
                        const blockEl = typeof mes.querySelector === 'function' ? mes.querySelector('.mes_block') : null;
                        if (blockEl) {
                            for (const ps of ['::before', '::after']) {
                                const pcs = window.getComputedStyle(blockEl, ps);
                                const rawC = pcs ? pcs.getPropertyValue('content') : '';
                                if (rawC && rawC !== 'none' && rawC !== 'normal' && pcs.getPropertyValue('display') !== 'none') {
                                    bonus += 55;
                                }
                            }
                        }
                        if (typeof mes.querySelector === 'function' && mes.querySelector('.avatar img, .mesAvatarWrapper img, .mes_text img, .mes_text svg')) {
                            bonus += 55;
                        }
                    } catch (_e) { /* ignore */ }
                    return Math.min(200, bonus);
                }

                // 在用户点开顶部设置抽屉前实时记住聊天视口的主楼层，防止个别手机打开全屏设置抽屉后底层 #chat 布局变化
                let lastFramedViewportMes = null;
                let lastFramedViewportAt = 0;
                function snapshotLiveVisibleChatMesBeforeDrawer() {
                    try {
                        const chatEl = document.getElementById('chat');
                        if (!chatEl) return;
                        const { viewTop, viewBottom, vw } = getVisibleChatViewportBounds();
                        const rayHits = countScreenRaycastHitsPerMes(viewTop, viewBottom, vw);
                        let bestMes = null;
                        let bestHits = 0;
                        for (const [m, h] of rayHits.entries()) {
                            if (m.getAttribute?.('is_system') === 'true') continue;
                            if (h > bestHits) {
                                bestHits = h;
                                bestMes = m;
                            }
                        }
                        if (bestMes && bestHits >= 3) {
                            lastFramedViewportMes = bestMes;
                            lastFramedViewportAt = Date.now();
                        }
                    } catch (_e) { /* ignore */ }
                }
                const topSettingsHolderForSnap = document.getElementById('top-settings-holder') || document.getElementById('top-bar');
                if (topSettingsHolderForSnap && typeof topSettingsHolderForSnap.addEventListener === 'function') {
                    topSettingsHolderForSnap.addEventListener('pointerdown', snapshotLiveVisibleChatMesBeforeDrawer, { passive: true, capture: true });
                    topSettingsHolderForSnap.addEventListener('touchstart', snapshotLiveVisibleChatMesBeforeDrawer, { passive: true, capture: true });
                }

                // 智能锁定目标消息卡：兼容 display:contents + 穿透抽屉射线采样，确保手动抓拍 100% 拍到用户屏幕正对准的楼层（如 #505）！
                function pickTargetMessagesForCapture({ preferViewport = false } = {}) {
                    const chatEl = document.getElementById('chat');
                    if (!chatEl) return { primaryMes: null, nextMes: null };

                    let allCandidates = [];
                    const children = chatEl.children || [];
                    const scanLimit = preferViewport ? children.length : Math.min(children.length, 32);
                    const startIdx = Math.max(0, children.length - scanLimit);
                    for (let i = startIdx; i < children.length; i++) {
                        const el = children[i];
                        if (el && el.classList && el.classList.contains('mes')) {
                            allCandidates.push(el);
                        }
                    }
                    if (allCandidates.length === 0 && typeof chatEl.querySelectorAll === 'function') {
                        const allNested = Array.from(chatEl.querySelectorAll('.mes'));
                        allCandidates = preferViewport ? allNested : allNested.slice(-24);
                    }
                    if (allCandidates.length === 0) return { primaryMes: null, nextMes: null };

                    let validMes = allCandidates.filter(m => {
                        const cs = window.getComputedStyle(m);
                        if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity || '1') < 0.05) return false;
                        const r = getEffectiveMesRect(m);
                        return r.width >= 60 && r.height >= 28;
                    });
                    if (validMes.length === 0) {
                        validMes = allCandidates.filter(m => {
                            const cs = window.getComputedStyle(m);
                            return cs.display !== 'none' && cs.visibility !== 'hidden' && m.getAttribute('is_system') !== 'true';
                        });
                    }
                    if (validMes.length === 0) return { primaryMes: null, nextMes: null };

                    const normalChatMes = validMes.filter(m => m.getAttribute('is_system') !== 'true');
                    const pool = normalChatMes.length > 0 ? normalChatMes : validMes;
                    const { viewTop, viewBottom, vw } = getVisibleChatViewportBounds();

                    if (preferViewport) {
                        const rayHits = countScreenRaycastHitsPerMes(viewTop, viewBottom, vw);
                        let bestVisIdx = -1;
                        let bestVisScore = -Infinity;
                        for (let idx = 0; idx < pool.length; idx++) {
                            const mes = pool[idx];
                            const r = getEffectiveMesRect(mes);
                            const overlap = Math.max(0, Math.min(r.bottom, viewBottom) - Math.max(r.top, viewTop));
                            const hits = rayHits.get(mes) || 0;
                            if (overlap < 24 && hits < 1.5) continue;
                            const h = r.height || 260;
                            let vScore = overlap * 2.8 + hits * 55;
                            // 若上一条消息绝大部分已滚出屏幕顶边、仅剩不到 68px 的底边尾巴露在顶部（如图1顶边露出一线的 #504），大幅降权，绝不抢走屏幕中央的主楼层（#505）！
                            if (r.top < viewTop - 36 && overlap < 68) {
                                vScore -= 420;
                            }
                            if (h < 68) vScore -= 260;
                            if (mes.getAttribute && mes.getAttribute('is_user') === 'false') vScore += 125;
                            vScore += scoreMessageDecorRichness(mes) * 0.65;
                            if (vScore >= bestVisScore) {
                                bestVisScore = vScore;
                                bestVisIdx = idx;
                            }
                        }
                        if (bestVisIdx >= 0) {
                            return {
                                primaryMes: pool[bestVisIdx],
                                nextMes: bestVisIdx + 1 < pool.length ? pool[bestVisIdx + 1] : null,
                            };
                        }
                        if (lastFramedViewportMes && (Date.now() - lastFramedViewportAt) < 120000) {
                            const snapIdx = pool.indexOf(lastFramedViewportMes);
                            if (snapIdx >= 0) {
                                return {
                                    primaryMes: pool[snapIdx],
                                    nextMes: snapIdx + 1 < pool.length ? pool[snapIdx + 1] : null,
                                };
                            }
                        }
                    }

                    // 自动抓拍（或测试环境无视口交集兜底）：聚焦末尾 6 条消息，使用 getEffectiveMesRect 兼容 display:contents，优先有立绘/装饰伪元素的最新角色消息卡！
                    const tailStart = Math.max(0, pool.length - 6);
                    let bestIdx = pool.length - 1;
                    let bestScore = -Infinity;

                    for (let idx = tailStart; idx < pool.length; idx++) {
                        const mes = pool[idx];
                        const r = getEffectiveMesRect(mes);
                        const h = r.height || 260;
                        const recencyOrder = idx - tailStart;
                        let score = recencyOrder * 65;

                        if (h < 68) {
                            score -= 260;
                        } else if (h >= 85 && h <= 760) {
                            score += 130;
                        } else if (h > 760) {
                            score += 110;
                        }
                        if (mes.getAttribute && mes.getAttribute('is_user') === 'false') {
                            score += 155;
                        }
                        score += scoreMessageDecorRichness(mes);
                        const overlap = Math.max(0, Math.min(r.bottom, viewBottom) - Math.max(r.top, viewTop));
                        if (overlap >= 75) {
                            score += 90;
                        }
                        if (score >= bestScore) {
                            bestScore = score;
                            bestIdx = idx;
                        }
                    }

                    return {
                        primaryMes: pool[bestIdx],
                        nextMes: bestIdx + 1 < pool.length ? pool[bestIdx + 1] : null,
                    };
                }

                async function buildBackdropLayerNode(srcEl, pseudo, frameWidth, frameHeight, budgetState) {
                    if (!srcEl) return null;
                    const baseCs = window.getComputedStyle(srcEl);
                    if (baseCs.display === 'none' || baseCs.visibility === 'hidden' || parseFloat(baseCs.opacity || '1') <= 0.01) return null;

                    const cs = pseudo ? window.getComputedStyle(srcEl, pseudo) : baseCs;
                    if (!cs) return null;
                    if (pseudo) {
                        const rawC = cs.getPropertyValue('content');
                        if (!rawC || rawC === 'none' || rawC === 'normal' || cs.display === 'none') return null;
                    }
                    const hasBgColor = cs.backgroundColor && cs.backgroundColor !== 'rgba(0, 0, 0, 0)' && cs.backgroundColor !== 'transparent';
                    const hasBgImg = cs.backgroundImage && cs.backgroundImage !== 'none';
                    if (!hasBgColor && !hasBgImg) return null;

                    // 始终将背景层完整铺满 (0, 0, frameWidth, frameHeight)，彻底杜绝因负坐标偏移导致左边留白、右边背景凸出一块！
                    const layer = createXhtmlElement('div');
                    layer.style.setProperty('position', 'absolute');
                    layer.style.setProperty('left', '0px');
                    layer.style.setProperty('top', '0px');
                    layer.style.setProperty('width', `${Math.round(frameWidth)}px`);
                    layer.style.setProperty('height', `${Math.round(frameHeight)}px`);
                    if (hasBgColor) layer.style.setProperty('background-color', cs.backgroundColor);
                    if (hasBgImg) {
                        layer.style.setProperty('background-image', await inlineAllCssUrls(cs.backgroundImage, budgetState, 360));
                        const bgSize = cs.backgroundSize && cs.backgroundSize !== 'auto' ? cs.backgroundSize : 'cover';
                        const bgPos = cs.backgroundPosition || 'center center';
                        layer.style.setProperty('background-size', bgSize);
                        layer.style.setProperty('background-position', bgPos);
                        if (cs.backgroundRepeat) layer.style.setProperty('background-repeat', cs.backgroundRepeat);
                    }
                    if (cs.opacity && cs.opacity !== '1') layer.style.setProperty('opacity', cs.opacity);
                    if (cs.filter && cs.filter !== 'none') layer.style.setProperty('filter', cs.filter);
                    return layer;
                }

                async function captureCurrentTavernThumbnail({ allowSyntheticIfEmpty = false, preferViewport = false } = {}) {
                    const chatEl = document.getElementById('chat');
                    let tempInjectedMes = null;

                    try {
                        let { primaryMes, nextMes } = pickTargetMessagesForCapture({ preferViewport });

                        if (!primaryMes) {
                            if (!allowSyntheticIfEmpty || !chatEl) return null;
                            tempInjectedMes = document.createElement('div');
                            tempInjectedMes.className = 'mes';
                            tempInjectedMes.setAttribute('mesid', '1');
                            tempInjectedMes.setAttribute('is_user', 'false');
                            tempInjectedMes.setAttribute('is_system', 'false');
                            tempInjectedMes.innerHTML = `
                                <div class="mesAvatarWrapper"><div class="avatar"><img src="/img/ai4.png" alt=""></div></div>
                                <div class="mes_block">
                                    <div class="ch_name flex-container justifySpaceBetween"><span class="name_text">角色预览</span></div>
                                    <div class="mes_text"><p><em>*微风拂过窗台*</em> “已套用当前聊天气泡与装饰样式。”</p></div>
                                </div>`;
                            chatEl.appendChild(tempInjectedMes);
                            void tempInjectedMes.offsetHeight;
                            primaryMes = tempInjectedMes;
                            nextMes = null;
                        }

                        const vw = Math.max(280, window.innerWidth || document.documentElement.clientWidth || 390);
                        const OUT_W = 420;
                        const OUT_H = 420; // 1:1 正方卡片比例，把「完整装饰消息卡 + 底部用户输入框」精准居中同框定格！

                        const mesRect = getEffectiveMesRect(primaryMes);
                        const mesW = Math.max(200, Math.round(mesRect.width || (vw - 16)));
                        const visMesBounds = measureVisualHorizontalBounds(primaryMes, mesW);

                        // 1. 检测消息框顶部/底部真实探出边界的装饰高度（排除纯布局空 margin 与 translate(-50%,-50%) 伪偏移！）
                        const { topOutset: mesExtraTop, bottomOutset: mesExtraBottom } = measureElementVerticalOutsets(primaryMes, 240, 110);

                        // 2. 检测底部用户输入框外层容器 (#form_sheld 或 #send_form) 的真实可见宽度与顶饰探出高度
                        const rawFormSheld = document.getElementById('form_sheld');
                        const rawSendForm = document.getElementById('send_form');
                        let sendFormEl = null;
                        if (rawFormSheld) {
                            const fcs = window.getComputedStyle(rawFormSheld);
                            if (fcs.display !== 'none' && fcs.visibility !== 'hidden') sendFormEl = rawFormSheld;
                        }
                        if (!sendFormEl && rawSendForm) {
                            sendFormEl = rawSendForm;
                        }
                        let useSendForm = false;
                        let sendFormEstH = 0;
                        let sendExtraTop = 0;
                        let sendExtraBottom = 0;
                        let sendFormW = mesW;
                        let visSendBounds = { width: visMesBounds.width, centerShiftX: 0 };
                        if (sendFormEl) {
                            const sfCs = window.getComputedStyle(sendFormEl);
                            const sfRect = sendFormEl.getBoundingClientRect();
                            if (sfCs.display !== 'none' && sfCs.visibility !== 'hidden' && (sfRect.height >= 24 || sfRect.height === 0)) {
                                useSendForm = true;
                                const sfOutsets = measureElementVerticalOutsets(sendFormEl, 125, 36);
                                sendExtraTop = sfOutsets.topOutset;
                                sendExtraBottom = sfOutsets.bottomOutset;
                                const rawSfH = Math.min(110, Math.max(40, Math.round(sfRect.height || 50)));
                                const sendGap = Math.max(6, sendExtraTop);
                                sendFormEstH = rawSfH + sendGap + sendExtraBottom;
                                if (sfRect.width >= 170) {
                                    sendFormW = Math.round(sfRect.width);
                                    visSendBounds = measureVisualHorizontalBounds(sendFormEl, sendFormW);
                                }
                            }
                        }

                        // 紧贴真实可见主体宽度构图（消除窄卡片主题周围大圈背景留白，让主体美化界面占满约 88%~95% 画幅！）
                        const subjectW = Math.max(195, Math.max(visMesBounds.width, useSendForm ? visSendBounds.width : 0));
                        const padX = Math.round(Math.min(8, Math.max(5, subjectW * 0.018)));
                        const padTop = 6;
                        let frameW = subjectW + padX * 2;
                        let frameH = Math.round(frameW * (OUT_H / OUT_W));
                        if (useSendForm && sendFormW > frameW * 1.45) {
                            sendFormW = Math.max(subjectW, Math.round(frameW));
                        }

                        const rawMesH = Math.max(90, Math.round(mesRect.height || 260));
                        const { viewTop: liveViewTop, viewBottom: liveViewBottom } = getVisibleChatViewportBounds();
                        // 当用户手动滚动屏幕把一条长楼层滚到中下部对准某个局部画面再点「抓拍当前画面」时，按用户当前滚动视口位置精准取景！
                        const manualScrollOffsetPx = (preferViewport && !tempInjectedMes && mesRect.height > 260 && mesRect.top < liveViewTop - 64 && mesRect.bottom > liveViewTop + 80)
                            ? Math.round(liveViewTop - mesRect.top)
                            : 0;
                        let manualViewportSliceH = 0;

                        const totalVisualMesH = mesExtraTop + rawMesH + mesExtraBottom;
                        let availForMesVisual = frameH - padTop * 2 - sendFormEstH;

                        let clampOpts = null;
                        const primaryTextEl = primaryMes.querySelector('.mes_text');
                        if (manualScrollOffsetPx > 0) {
                            const visibleMesOnScreen = Math.max(150, Math.round(Math.min(mesRect.bottom, liveViewBottom) - liveViewTop));
                            manualViewportSliceH = Math.min(Math.round(subjectW * 0.92), visibleMesOnScreen);
                            if (manualViewportSliceH + sendFormEstH + padTop * 2 > frameH) {
                                frameH = manualViewportSliceH + sendFormEstH + padTop * 2;
                                frameW = Math.round(frameH * (OUT_W / OUT_H));
                            }
                        } else if (primaryTextEl) {
                            const textRect = primaryTextEl.getBoundingClientRect();
                            const textCs = window.getComputedStyle(primaryTextEl);
                            const fontPx = parseFloat(textCs.fontSize) || 14;
                            const lineH = parseFloat(textCs.lineHeight) || Math.round(fontPx * 1.55);
                            const textPadTop = parseFloat(textCs.paddingTop) || 0;
                            const textPadV = textPadTop + (parseFloat(textCs.paddingBottom) || 0);

                            const decorInsideTextH = measureDecorHeaderInsideMesText(primaryTextEl, Math.round(subjectW * 0.78));
                            const outerChromeH = Math.max(44, rawMesH - Math.max(0, textRect.height || 0));
                            const internalChromeH = outerChromeH + decorInsideTextH;
                            const fullDecorOverhead = mesExtraTop + internalChromeH + mesExtraBottom;
                            // 装饰头部越丰富，保留的正文行数越紧凑（1~3行），防止总高膨胀反过来把正方形画幅撑大导致主体卡片显小！
                            const minKeepLines = (fullDecorOverhead + sendFormEstH > subjectW * 0.80)
                                ? 1
                                : ((fullDecorOverhead + sendFormEstH > subjectW * 0.52) ? 2 : 3);
                            const minKeepLinesH = Math.round(lineH * minKeepLines + textPadV);

                            const maxSquareSide = Math.round(subjectW * 1.36);
                            if (availForMesVisual - fullDecorOverhead < minKeepLinesH) {
                                availForMesVisual = Math.min(
                                    maxSquareSide - sendFormEstH - padTop * 2,
                                    fullDecorOverhead + minKeepLinesH,
                                );
                                availForMesVisual = Math.max(140, availForMesVisual);
                                frameH = availForMesVisual + sendFormEstH + padTop * 2;
                                frameW = Math.round(frameH * (OUT_W / OUT_H));
                            }

                            if (totalVisualMesH > availForMesVisual + 6) {
                                const targetTextH = Math.max(minKeepLinesH, availForMesVisual - fullDecorOverhead);
                                const wholeLines = Math.max(minKeepLines, Math.floor((targetTextH - textPadV) / Math.max(12, lineH)));
                                const clampTextMaxH = Math.round(decorInsideTextH + wholeLines * lineH + textPadTop);

                                const autoHeightAncestors = new Set();
                                let cur = primaryTextEl.parentElement;
                                while (cur && cur !== primaryMes.parentElement) {
                                    autoHeightAncestors.add(cur);
                                    if (cur === primaryMes) break;
                                    cur = cur.parentElement;
                                }
                                clampOpts = {
                                    clampTextEl: primaryTextEl,
                                    clampTextMaxH,
                                    autoHeightAncestors,
                                    origMesHeight: rawMesH,
                                };
                            }
                        }

                        const budgetState = {
                            cacheMap: new Map(),
                            nodeCount: 0,
                            textChars: 0,
                        };

                        const rootCs = window.getComputedStyle(document.documentElement);
                        const fallbackText = rootCs.getPropertyValue('--SmartThemeBodyColor').trim() || '#333';
                        const textRgb = parseCssColorToRgba(fallbackText) || { r: 220, g: 220, b: 225 };
                        const isLight = (0.299 * textRgb.r + 0.587 * textRgb.g + 0.114 * textRgb.b) < 132;

                        // 兜底引擎 2：当个别手机内核拒绝 SVG foreignObject 时，按 1:1 真实手机比例在 Canvas 2D 直接绘制消息卡片（含背景壁纸、虚线/实线边框、贴纸装饰、圆形头像、角色名与正文），确保 100% 抓拍成功！
                        const paintMesCardFallbackToCanvas = async () => {
                            const outCanvas = document.createElement('canvas');
                            outCanvas.width = OUT_W;
                            outCanvas.height = OUT_H;
                            const ctx = outCanvas.getContext('2d');
                            if (!ctx) return null;
                            ctx.imageSmoothingEnabled = true;
                            ctx.imageSmoothingQuality = 'high';

                            const scale = OUT_W / Math.max(1, frameW);
                            ctx.fillStyle = isLight ? '#faf4ef' : '#161820';
                            ctx.fillRect(0, 0, OUT_W, OUT_H);

                            const loadInlinedImg = async (rawU, maxD = 260) => {
                                if (!rawU) return null;
                                const dUrl = await urlToInlinedDataUrl(rawU, budgetState, maxD);
                                if (!dUrl || dUrl === TRANSPARENT_1PX_GIF) return null;
                                return await new Promise(res => {
                                    const im = new Image();
                                    im.onload = () => res(im);
                                    im.onerror = () => res(null);
                                    im.src = dUrl;
                                });
                            };

                            const extractFirstCssUrl = (bgVal) => {
                                if (!bgVal || bgVal === 'none' || !/url\(/i.test(bgVal)) return '';
                                CSS_URL_TOKEN_RE.lastIndex = 0;
                                const m = CSS_URL_TOKEN_RE.exec(bgVal);
                                return m ? (m[1] || m[2] || m[3] || '').trim() : '';
                            };

                            const drawRoundRectPath = (x, y, w, h, rad) => {
                                const r = Math.max(0, Math.min(rad, w / 2, h / 2));
                                ctx.beginPath();
                                ctx.moveTo(x + r, y);
                                ctx.arcTo(x + w, y, x + w, y + h, r);
                                ctx.arcTo(x + w, y + h, x, y + h, r);
                                ctx.arcTo(x, y + h, x, y, r);
                                ctx.arcTo(x, y, x + w, y, r);
                                ctx.closePath();
                            };

                            // 1. 绘制真实聊天背景图与底色（等比 cover 裁剪，绝不横向拉伸）
                            for (const bgSrc of [document.body, document.getElementById('bg1'), document.getElementById('bg_custom'), document.getElementById('sheld'), chatEl]) {
                                if (!bgSrc) continue;
                                const bcs = window.getComputedStyle(bgSrc);
                                if (bcs.display === 'none' || bcs.visibility === 'hidden') continue;
                                if (bcs.backgroundColor && bcs.backgroundColor !== 'rgba(0, 0, 0, 0)' && bcs.backgroundColor !== 'transparent') {
                                    ctx.fillStyle = bcs.backgroundColor;
                                    ctx.fillRect(0, 0, OUT_W, OUT_H);
                                }
                                const bgU = extractFirstCssUrl(bcs.backgroundImage);
                                if (bgU) {
                                    const bgIm = await loadInlinedImg(bgU, 340);
                                    if (bgIm) {
                                        const iw = bgIm.naturalWidth || bgIm.width || OUT_W;
                                        const ih = bgIm.naturalHeight || bgIm.height || OUT_H;
                                        const coverR = Math.max(OUT_W / iw, OUT_H / ih);
                                        const dw = iw * coverR;
                                        const dh = ih * coverR;
                                        ctx.drawImage(bgIm, (OUT_W - dw) / 2, (OUT_H - dh) / 2, dw, dh);
                                    }
                                }
                            }

                            // 2. 绘制单张真实 .mes 卡片
                            const drawOneMesCard = async (mesNode, cardTopY, maxCardH) => {
                                if (!mesNode) return 0;
                                const mcs = window.getComputedStyle(mesNode);
                                const mr = mesNode.getBoundingClientRect();
                                const cardX = Math.round(padX * scale);
                                const cardW = Math.round(mesW * scale);
                                const rawH = Math.max(110, mr.height || 220);
                                const cardH = Math.min(maxCardH, Math.round(rawH * scale));
                                const rad = Math.min(22, Math.round((parseFloat(mcs.borderRadius) || 12) * scale));

                                const blockEl = mesNode.querySelector('.mes_block');
                                const bcs = blockEl ? window.getComputedStyle(blockEl) : null;
                                const cardFill = (mcs.backgroundColor && mcs.backgroundColor !== 'rgba(0, 0, 0, 0)' && mcs.backgroundColor !== 'transparent')
                                    ? mcs.backgroundColor
                                    : ((bcs?.backgroundColor && bcs.backgroundColor !== 'rgba(0, 0, 0, 0)' && bcs.backgroundColor !== 'transparent')
                                        ? bcs.backgroundColor
                                        : (isLight ? 'rgba(255, 250, 245, 0.92)' : 'rgba(28, 31, 40, 0.88)'));

                                ctx.save();
                                drawRoundRectPath(cardX, cardTopY, cardW, cardH, rad);
                                ctx.fillStyle = cardFill;
                                ctx.fill();
                                ctx.clip();

                                // 卡片背景贴纸/纹理
                                for (const el of [mesNode, blockEl].filter(Boolean)) {
                                    const ecs = window.getComputedStyle(el);
                                    const u = extractFirstCssUrl(ecs.backgroundImage);
                                    if (u) {
                                        const stIm = await loadInlinedImg(u, 260);
                                        if (stIm) ctx.drawImage(stIm, cardX, cardTopY, cardW, cardH);
                                    }
                                }

                                // 伪元素 ::before 顶部装饰文案或贴纸
                                let innerCursorY = cardTopY + Math.round(12 * scale);
                                const beforeCs = window.getComputedStyle(mesNode, '::before');
                                if (beforeCs && beforeCs.content && beforeCs.content !== 'none' && beforeCs.content !== 'normal') {
                                    const bUrl = extractFirstCssUrl(beforeCs.backgroundImage) || extractFirstCssUrl(beforeCs.content);
                                    if (bUrl) {
                                        const bIm = await loadInlinedImg(bUrl, 180);
                                        if (bIm) {
                                            const bh = Math.min(Math.round(42 * scale), cardH * 0.22);
                                            const bw = bh * ((bIm.naturalWidth || 1) / Math.max(1, bIm.naturalHeight || 1));
                                            ctx.drawImage(bIm, cardX + Math.round(12 * scale), innerCursorY, bw, bh);
                                        }
                                    }
                                    const bTxt = resolveCssPseudoContentText(beforeCs.content, mesNode);
                                    if (bTxt) {
                                        ctx.font = `bold ${Math.max(11, Math.round(15 * scale))}px sans-serif`;
                                        ctx.fillStyle = beforeCs.color || fallbackText;
                                        ctx.fillText(bTxt.slice(0, 28), cardX + Math.round(14 * scale), innerCursorY + Math.round(15 * scale));
                                        innerCursorY += Math.round(22 * scale);
                                    }
                                }

                                // 角色头像（按真实位置在左侧或右侧绘制圆形/圆角头像）
                                const avatarImgEl = mesNode.querySelector('.avatar img, .mesAvatarWrapper img');
                                const avSize = Math.round(42 * scale);
                                let avatarOnRight = false;
                                if (avatarImgEl) {
                                    const ar = avatarImgEl.getBoundingClientRect();
                                    if (mr.width > 0 && (ar.left - mr.left) > mr.width * 0.52) avatarOnRight = true;
                                    const avIm = await loadInlinedImg(avatarImgEl.currentSrc || avatarImgEl.getAttribute('src') || '', 160);
                                    if (avIm) {
                                        const ax = avatarOnRight ? (cardX + cardW - avSize - Math.round(14 * scale)) : (cardX + Math.round(14 * scale));
                                        const ay = cardTopY + Math.round(14 * scale);
                                        ctx.save();
                                        drawRoundRectPath(ax, ay, avSize, avSize, avSize / 2);
                                        ctx.clip();
                                        ctx.drawImage(avIm, ax, ay, avSize, avSize);
                                        ctx.restore();
                                    }
                                }

                                const textLeft = cardX + Math.round((avatarImgEl && !avatarOnRight ? 66 : 16) * scale);
                                const textMaxW = cardW - Math.round((avatarImgEl ? 82 : 32) * scale);

                                // 角色名
                                const nameEl = mesNode.querySelector('.name_text, .ch_name');
                                const nameStr = (nameEl?.textContent || '角色').trim().slice(0, 24);
                                const ncs = nameEl ? window.getComputedStyle(nameEl) : mcs;
                                ctx.font = `bold ${Math.max(12, Math.round(15 * scale))}px sans-serif`;
                                ctx.fillStyle = ncs.color || fallbackText;
                                innerCursorY += Math.round(15 * scale);
                                ctx.fillText(nameStr, textLeft, innerCursorY);
                                innerCursorY += Math.round(10 * scale);

                                // 消息正文换行绘制
                                const mesTextNode = mesNode.querySelector('.mes_text');
                                const tcs = mesTextNode ? window.getComputedStyle(mesTextNode) : mcs;
                                const rawBody = (mesTextNode?.innerText || mesTextNode?.textContent || '').replace(/\s+\n/g, '\n').trim().slice(0, 140);
                                const fontPx = Math.max(11, Math.round((parseFloat(tcs.fontSize) || 14.5) * scale));
                                const lineH = Math.round(fontPx * 1.48);
                                ctx.font = `${fontPx}px sans-serif`;
                                ctx.fillStyle = tcs.color || fallbackText;

                                const bottomReserve = cardTopY + cardH - Math.round(22 * scale);
                                for (const para of rawBody.split('\n').filter(Boolean)) {
                                    let line = '';
                                    for (const ch of para) {
                                        const test = line + ch;
                                        if (ctx.measureText(test).width > textMaxW && line) {
                                            innerCursorY += lineH;
                                            if (innerCursorY > bottomReserve) break;
                                            ctx.fillText(line, cardX + Math.round(16 * scale), innerCursorY);
                                            line = ch;
                                        } else {
                                            line = test;
                                        }
                                    }
                                    if (innerCursorY > bottomReserve) break;
                                    if (line) {
                                        innerCursorY += lineH;
                                        if (innerCursorY <= bottomReserve) {
                                            ctx.fillText(line, cardX + Math.round(16 * scale), innerCursorY);
                                        }
                                    }
                                    innerCursorY += Math.round(4 * scale);
                                }

                                // 伪元素 ::after 底部祝福条文案
                                const afterCs = window.getComputedStyle(mesNode, '::after');
                                if (afterCs && afterCs.content && afterCs.content !== 'none' && afterCs.content !== 'normal') {
                                    const aTxt = resolveCssPseudoContentText(afterCs.content, mesNode);
                                    if (aTxt) {
                                        ctx.font = `${Math.max(9, Math.round(11 * scale))}px sans-serif`;
                                        ctx.fillStyle = afterCs.color || ncs.color || fallbackText;
                                        ctx.fillText(aTxt.slice(0, 42), cardX + Math.round(16 * scale), cardTopY + cardH - Math.round(8 * scale));
                                    }
                                }
                                ctx.restore();

                                // 实线 / 虚线缝线边框还原
                                const bw = parseFloat(mcs.borderTopWidth) || (bcs ? parseFloat(bcs.borderTopWidth) : 0) || 1;
                                const bs = (mcs.borderTopStyle && mcs.borderTopStyle !== 'none') ? mcs.borderTopStyle : (bcs?.borderTopStyle || 'solid');
                                const bc = (mcs.borderTopStyle && mcs.borderTopStyle !== 'none') ? mcs.borderTopColor : (bcs?.borderTopColor || 'rgba(150,150,150,0.32)');
                                if (bs !== 'none' && bw > 0) {
                                    ctx.save();
                                    drawRoundRectPath(cardX + 1, cardTopY + 1, cardW - 2, cardH - 2, rad);
                                    if (bs === 'dashed' || bs === 'dotted') {
                                        ctx.setLineDash(bs === 'dotted' ? [2, 3] : [6, 5]);
                                    }
                                    ctx.lineWidth = Math.max(1, Math.min(3, bw * scale));
                                    ctx.strokeStyle = bc;
                                    ctx.stroke();
                                    ctx.restore();
                                }
                                return cardH;
                            };

                            const topPadScaled = Math.round(padTop * scale);
                            const sfReserveScaled = useSendForm ? Math.round(58 * scale) : 0;
                            const primaryMaxH = OUT_H - topPadScaled * 2 - (sfReserveScaled ? (sfReserveScaled + Math.round(10 * scale)) : 0);
                            const drawnH = await drawOneMesCard(primaryMes, topPadScaled, Math.max(120, primaryMaxH));

                            if (useSendForm && sendFormEl) {
                                const taEl = document.getElementById('send_textarea');
                                const sfInner = rawSendForm || sendFormEl;
                                const sfCs = window.getComputedStyle(sfInner);
                                const taCs = taEl ? window.getComputedStyle(taEl) : sfCs;
                                const barW = Math.round(sendFormW * scale);
                                const barH = Math.max(38, Math.round(48 * scale));
                                const barX = Math.round((OUT_W - barW) / 2);
                                const barY = Math.min(OUT_H - barH - topPadScaled, topPadScaled + drawnH + Math.round(12 * scale));
                                const barRad = Math.min(24, Math.round((parseFloat(taCs.borderRadius) || parseFloat(sfCs.borderRadius) || 20) * scale));
                                const barFill = (taCs.backgroundColor && taCs.backgroundColor !== 'rgba(0, 0, 0, 0)' && taCs.backgroundColor !== 'transparent')
                                    ? taCs.backgroundColor
                                    : ((sfCs.backgroundColor && sfCs.backgroundColor !== 'rgba(0, 0, 0, 0)' && sfCs.backgroundColor !== 'transparent')
                                        ? sfCs.backgroundColor
                                        : (isLight ? 'rgba(255, 252, 249, 0.94)' : 'rgba(30, 33, 42, 0.90)'));
                                ctx.save();
                                drawRoundRectPath(barX, barY, barW, barH, barRad);
                                ctx.fillStyle = barFill;
                                ctx.fill();
                                ctx.lineWidth = 1.2;
                                ctx.strokeStyle = taCs.borderTopColor || sfCs.borderTopColor || 'rgba(160, 150, 155, 0.38)';
                                ctx.stroke();
                                const phText = ((taEl?.value || taEl?.getAttribute?.('placeholder') || '').trim() || '输入消息...').slice(0, 26);
                                ctx.font = `${Math.max(11, Math.round(13 * scale))}px sans-serif`;
                                ctx.fillStyle = taCs.color || fallbackText;
                                ctx.globalAlpha = 0.78;
                                ctx.textAlign = taCs.textAlign === 'center' ? 'center' : 'left';
                                const tx = taCs.textAlign === 'center' ? (barX + barW / 2) : (barX + Math.round(16 * scale));
                                ctx.fillText(phText, tx, barY + Math.round(barH * 0.62));
                                ctx.restore();
                            } else {
                                const remainH = OUT_H - topPadScaled - drawnH - Math.round(10 * scale);
                                if (nextMes && remainH >= 56) {
                                    await drawOneMesCard(nextMes, topPadScaled + drawnH + Math.round(10 * scale), remainH);
                                }
                            }

                            let fbBlob = await new Promise(resolve => outCanvas.toBlob(resolve, 'image/webp', 0.80));
                            if (!fbBlob || fbBlob.type === 'image/png') {
                                fbBlob = await new Promise(resolve => outCanvas.toBlob(resolve, 'image/jpeg', 0.82));
                            }
                            return fbBlob;
                        };

                        // 引擎 1：标准 XHTML 命名空间 SVG foreignObject 1:1 真实渲染（注意：绝不手动重复 setAttribute('xmlns')，避免 Chrome XML 解析器报 Attribute xmlns redefined！）
                        try {
                            const xhtmlRoot = createXhtmlElement('div');
                            xhtmlRoot.style.cssText = `position:relative;width:${frameW}px;height:${frameH}px;overflow:hidden;margin:0;padding:0;box-sizing:border-box;background:${isLight ? '#faf4ef' : '#161820'};`;

                            for (const bgSrc of [
                                document.documentElement,
                                document.body,
                                document.getElementById('bg1'),
                                document.getElementById('bg2'),
                                document.getElementById('bg_custom'),
                                document.getElementById('sheld'),
                                chatEl,
                            ]) {
                                if (!bgSrc) continue;
                                for (const pseudo of [null, '::before', '::after']) {
                                    const bgLayer = await buildBackdropLayerNode(bgSrc, pseudo, frameW, frameH, budgetState);
                                    if (bgLayer) xhtmlRoot.appendChild(bgLayer);
                                }
                            }

                            const cardsHolder = createXhtmlElement('div');
                            cardsHolder.style.cssText = `position:relative;z-index:3;width:${frameW - padX * 2}px;min-height:${frameH - padTop * 2}px;margin:${padTop}px auto;display:flex;flex-direction:column;justify-content:center;align-items:center;overflow:visible;`;

                            const clonedPrimary = await cloneSubtreeWithBudget(primaryMes, budgetState, clampOpts, false);
                            if (clonedPrimary) {
                                const origPrimaryCs = window.getComputedStyle(primaryMes);
                                if (origPrimaryCs && origPrimaryCs.getPropertyValue('display') === 'contents') {
                                    const chatCs = chatEl ? window.getComputedStyle(chatEl) : null;
                                    const parentDisp = chatCs ? chatCs.getPropertyValue('display') : '';
                                    if (parentDisp === 'flex' || parentDisp === 'inline-flex') {
                                        clonedPrimary.style.setProperty('display', 'flex', 'important');
                                        clonedPrimary.style.setProperty('flex-direction', chatCs.getPropertyValue('flex-direction') || 'column', 'important');
                                        if (chatCs.getPropertyValue('align-items')) clonedPrimary.style.setProperty('align-items', chatCs.getPropertyValue('align-items'), 'important');
                                        if (chatCs.getPropertyValue('row-gap')) clonedPrimary.style.setProperty('row-gap', chatCs.getPropertyValue('row-gap'), 'important');
                                    } else {
                                        clonedPrimary.style.setProperty('display', 'block', 'important');
                                    }
                                }
                                clonedPrimary.style.setProperty('box-sizing', 'border-box', 'important');
                                clonedPrimary.style.setProperty('width', `${mesW}px`, 'important');
                                clonedPrimary.style.setProperty('max-width', `${mesW}px`, 'important');
                                clonedPrimary.style.setProperty('flex-shrink', '0', 'important');
                                if (Math.abs(visMesBounds.centerShiftX) > 2) {
                                    clonedPrimary.style.setProperty('transform', `translateX(${-visMesBounds.centerShiftX}px)`, 'important');
                                }
                                if (manualScrollOffsetPx > 0 && manualViewportSliceH > 0) {
                                    // 用户手动滚动到了长楼层的中下部：用视口裁剪窗精准框出用户眼睛正在看的这一截画面！
                                    const sliceViewport = createXhtmlElement('div');
                                    sliceViewport.style.cssText = `position:relative;width:${frameW - padX * 2}px;height:${manualViewportSliceH}px;overflow:hidden;display:flex;flex-direction:column;align-items:center;flex-shrink:0;`;
                                    clonedPrimary.style.setProperty('overflow', 'visible', 'important');
                                    clonedPrimary.style.setProperty('margin-top', `${-manualScrollOffsetPx}px`, 'important');
                                    clonedPrimary.style.setProperty('margin-right', 'auto', 'important');
                                    clonedPrimary.style.setProperty('margin-bottom', '0px', 'important');
                                    clonedPrimary.style.setProperty('margin-left', 'auto', 'important');
                                    sliceViewport.appendChild(clonedPrimary);
                                    cardsHolder.appendChild(sliceViewport);
                                } else {
                                    clonedPrimary.style.setProperty('overflow', 'visible', 'important');
                                    clonedPrimary.style.setProperty('margin-top', `${mesExtraTop}px`, 'important');
                                    clonedPrimary.style.setProperty('margin-right', 'auto', 'important');
                                    clonedPrimary.style.setProperty('margin-bottom', `${mesExtraBottom}px`, 'important');
                                    clonedPrimary.style.setProperty('margin-left', 'auto', 'important');
                                    if (mesExtraTop === 0 && totalVisualMesH > availForMesVisual + 24 && (!clampOpts || (mesExtraTop + (clampOpts.origMesHeight || 0)) > availForMesVisual + 24)) {
                                        const topSlot = createXhtmlElement('div');
                                        topSlot.style.cssText = `position:relative;width:${frameW - padX * 2}px;max-height:${availForMesVisual}px;overflow:hidden;display:flex;flex-direction:column;align-items:center;flex-shrink:0;`;
                                        topSlot.appendChild(clonedPrimary);
                                        cardsHolder.appendChild(topSlot);
                                    } else {
                                        cardsHolder.appendChild(clonedPrimary);
                                    }
                                }

                                let appendedSendForm = false;
                                if (useSendForm && sendFormEl) {
                                    const sendBudget = { count: 0 };
                                    const clonedSend = await cloneSendFormSubtree(sendFormEl, sendBudget, budgetState, true);
                                    if (clonedSend) {
                                        clonedSend.style.setProperty('position', 'relative', 'important');
                                        clonedSend.style.setProperty('top', 'auto', 'important');
                                        clonedSend.style.setProperty('bottom', 'auto', 'important');
                                        clonedSend.style.setProperty('left', 'auto', 'important');
                                        clonedSend.style.setProperty('right', 'auto', 'important');
                                        clonedSend.style.setProperty('transform', Math.abs(visSendBounds.centerShiftX) > 2 ? `translateX(${-visSendBounds.centerShiftX}px)` : 'none', 'important');
                                        clonedSend.style.setProperty('box-sizing', 'border-box', 'important');
                                        clonedSend.style.setProperty('width', `${sendFormW}px`, 'important');
                                        clonedSend.style.setProperty('max-width', `${sendFormW}px`, 'important');
                                        clonedSend.style.setProperty('flex-shrink', '0', 'important');
                                        clonedSend.style.setProperty('margin-top', `${Math.max(6, sendExtraTop)}px`, 'important');
                                        clonedSend.style.setProperty('margin-right', 'auto', 'important');
                                        clonedSend.style.setProperty('margin-bottom', `${sendExtraBottom}px`, 'important');
                                        clonedSend.style.setProperty('margin-left', 'auto', 'important');
                                        clonedSend.style.setProperty('overflow', 'visible', 'important');
                                        cardsHolder.appendChild(clonedSend);
                                        appendedSendForm = true;
                                    }
                                }

                                if (!appendedSendForm && !clampOpts && nextMes && budgetState.nodeCount < MAX_CAPTURE_NODES - 12 && (frameH - padTop - totalVisualMesH) >= 52) {
                                    const nextRect = nextMes.getBoundingClientRect();
                                    const nextOut = measureElementVerticalOutsets(nextMes, 180, 60);
                                    const realGap = Math.max(8 + nextOut.topOutset, Math.min(48, Math.round(nextRect.top - mesRect.bottom)));
                                    const clonedNext = await cloneSubtreeWithBudget(nextMes, budgetState, null, false);
                                    if (clonedNext) {
                                        clonedNext.style.setProperty('box-sizing', 'border-box', 'important');
                                        clonedNext.style.setProperty('width', `${Math.round(nextRect.width || mesW)}px`, 'important');
                                        clonedNext.style.setProperty('max-width', `${mesW}px`, 'important');
                                        clonedNext.style.setProperty('margin-top', `${realGap}px`, 'important');
                                        clonedNext.style.setProperty('margin-right', 'auto', 'important');
                                        clonedNext.style.setProperty('margin-bottom', '0px', 'important');
                                        clonedNext.style.setProperty('margin-left', 'auto', 'important');
                                        cardsHolder.appendChild(clonedNext);
                                    }
                                }

                                xhtmlRoot.appendChild(cardsHolder);

                                const svgEl = document.createElementNS(SVG_NS, 'svg');
                                svgEl.setAttribute('width', String(frameW));
                                svgEl.setAttribute('height', String(frameH));
                                svgEl.setAttribute('viewBox', `0 0 ${frameW} ${frameH}`);

                                // 提取主题内联的小体积装饰艺术英文字体（如 Santa Sweetie 手写体，单字体 <=110KB、总计 <=180KB），跳过数 MB 的中文字库保证手机零卡顿
                                try {
                                    let fontCssAcc = '';
                                    const styleTags = Array.from(document.querySelectorAll ? document.querySelectorAll('style') : []);
                                    const ffRe = /@font-face\s*\{[^}]{10,150000}\}/gi;
                                    for (const st of styleTags) {
                                        const rawCss = st.textContent || '';
                                        if (!rawCss || !rawCss.includes('@font-face')) continue;
                                        let fm;
                                        ffRe.lastIndex = 0;
                                        while ((fm = ffRe.exec(rawCss)) !== null) {
                                            const block = fm[0];
                                            if (block.length <= 380 * 1024 && /url\(\s*['"]?data:/i.test(block) && !/url\(\s*['"]?https?:/i.test(block)) {
                                                if (fontCssAcc.length + block.length <= 460 * 1024) {
                                                    fontCssAcc += block + '\n';
                                                }
                                            }
                                        }
                                    }
                                    if (fontCssAcc) {
                                        const svgStyle = document.createElementNS(SVG_NS, 'style');
                                        svgStyle.textContent = fontCssAcc;
                                        svgEl.appendChild(svgStyle);
                                    }
                                } catch (_fe) { /* ignore */ }

                                const foreignObj = document.createElementNS(SVG_NS, 'foreignObject');
                                foreignObj.setAttribute('x', '0');
                                foreignObj.setAttribute('y', '0');
                                foreignObj.setAttribute('width', String(frameW));
                                foreignObj.setAttribute('height', String(frameH));
                                foreignObj.appendChild(xhtmlRoot);
                                svgEl.appendChild(foreignObj);

                                let svgMarkup = new XMLSerializer().serializeToString(svgEl);
                                if (!svgMarkup.includes('xmlns="http://www.w3.org/2000/svg"')) {
                                    svgMarkup = svgMarkup.replace(/^<svg\b/, `<svg xmlns="${SVG_NS}"`);
                                }
                                // 清除非法控制字符、防止重复 xmlns；注意前瞻必须包裹引号 (?!\s*(?:&quot;|["'])?\s*data:)，绝不能回溯误删已内联的 url(&quot;data:image/...&quot;) 贴纸，且未内联项替换为 1px 透明 GIF 以保持多层 background-image 语法合法！
                                svgMarkup = svgMarkup
                                    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\uFFFE\uFFFF]/g, '')
                                    .replace(/(\sxmlns="[^"]+")\1+/g, '$1')
                                    .replace(/url\((?!\s*(?:&quot;|["'])?\s*data:)[^)]*\)/gi, `url('${TRANSPARENT_1PX_GIF}')`);

                                if (svgMarkup.length <= MAX_SVG_MARKUP_CHARS) {
                                    const loadSvgToImg = async () => {
                                        const dataUri = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgMarkup)}`;
                                        try {
                                            return await new Promise((resolve, reject) => {
                                                const im = new Image();
                                                im.onload = () => resolve(im);
                                                im.onerror = reject;
                                                im.src = dataUri;
                                            });
                                        } catch (_dataErr) {
                                            const svgBlob = new Blob([svgMarkup], { type: 'image/svg+xml;charset=utf-8' });
                                            const svgBlobUrl = URL.createObjectURL(svgBlob);
                                            try {
                                                return await new Promise((resolve, reject) => {
                                                    const im = new Image();
                                                    im.onload = () => resolve(im);
                                                    im.onerror = reject;
                                                    im.src = svgBlobUrl;
                                                });
                                            } finally {
                                                URL.revokeObjectURL(svgBlobUrl);
                                            }
                                        }
                                    };

                                    const renderedImg = await loadSvgToImg();
                                    const outCanvas = document.createElement('canvas');
                                    outCanvas.width = OUT_W;
                                    outCanvas.height = OUT_H;
                                    const outCtx = outCanvas.getContext('2d');
                                    if (outCtx) {
                                        outCtx.imageSmoothingEnabled = true;
                                        outCtx.imageSmoothingQuality = 'high';
                                        outCtx.drawImage(renderedImg, 0, 0, OUT_W, OUT_H);
                                        let blob = await new Promise(resolve => outCanvas.toBlob(resolve, 'image/webp', 0.80));
                                        if (!blob || blob.type === 'image/png') {
                                            blob = await new Promise(resolve => outCanvas.toBlob(resolve, 'image/jpeg', 0.82));
                                        }
                                        if (blob && blob.size > 0) return blob;
                                    }
                                } else {
                                    console.warn(`[Theme Manager] SVG 体积 (${Math.round(svgMarkup.length / 1024)}KB) 超限，自动切换轻量 Canvas 2D 卡片直绘引擎。`);
                                }
                            }
                        } catch (svgErr) {
                            console.warn('[Theme Manager] SVG foreignObject 渲染受限，已无缝切换 Canvas 2D 卡片直绘引擎:', svgErr);
                        }

                        return await paintMesCardFallbackToCanvas();
                    } catch (err) {
                        console.warn('[Theme Manager] 消息板块轻量抓拍异常:', err);
                        return null;
                    } finally {
                        if (tempInjectedMes) {
                            tempInjectedMes.remove();
                        }
                    }
                }

                function findSelectOptionByValue(selectEl, targetValue) {
                    if (!selectEl || !targetValue) return null;
                    return Array.from(selectEl.options).find(opt => opt.value === targetValue) || null;
                }

                function manualUpdateOriginalSelect(action, oldName, newName) {
                    const originalSelect = document.querySelector('#themes');
                    if (!originalSelect) return;
                    if (action === 'add') {
                        if (findSelectOptionByValue(originalSelect, newName)) return;
                        const option = document.createElement('option');
                        option.value = newName; option.textContent = newName;
                        originalSelect.appendChild(option);
                    } else if (action === 'delete') {
                        const optionToDelete = findSelectOptionByValue(originalSelect, oldName);
                        if (optionToDelete) optionToDelete.remove();
                    } else if (action === 'rename') {
                        const optionToRename = findSelectOptionByValue(originalSelect, oldName);
                        if (optionToRename) { optionToRename.value = newName; optionToRename.textContent = newName; }
                    }
                }

                // 同步 ST 原生的主题内存缓存（power-user.js 里的私有 themes 数组），
                // 避免绕过原生保存/删除流程导致缓存与磁盘不一致，从而不需要刷新页面
                function syncNativeThemeCache(oldName, newThemeObject) {
                    if (oldName && sessionLiveThemes.has(oldName) && (!newThemeObject || newThemeObject.name !== oldName)) {
                        sessionLiveThemes.delete(oldName);
                    }
                    if (newThemeObject && newThemeObject.name) {
                        rememberSessionLiveTheme(newThemeObject.name, newThemeObject);
                    }
                    if (oldName && typeof window.baibaokuRemoveNativeTheme === 'function') {
                        window.baibaokuRemoveNativeTheme(oldName);
                    }
                    if (newThemeObject && typeof window.baibaokuHydrateTheme === 'function') {
                        window.baibaokuHydrateTheme(newThemeObject);
                    }
                }

                // settings/get 在"酒馆桥/baibaoku"懒加载主题优化下，非当前激活的主题只会返回
                // { name, __baibaokuLazyTheme: true } 占位对象（不含 custom_css 等真实数据）。
                // 直接打插件暴露的 /v1/themes/get 端点按名字取真实文件内容，
                // 不依赖插件内部那个容易过期/对不上号的 lazyThemesArray 缓存。
                // 插件不存在或请求失败时返回 null，调用方各自决定怎么兜底。
                async function fetchFullThemeFromServer(name) {
                    if (!name) return null;
                    try {
                        const response = await fetch('/api/plugins/baibaoku/v1/themes/get', {
                            method: 'POST',
                            headers: getRequestHeaders(),
                            body: JSON.stringify({ name }),
                        });
                        if (!response.ok) return null;
                        const payload = await response.json();
                        return payload && payload.ok && payload.data ? payload.data : null;
                    } catch (error) {
                        console.error('获取完整主题数据失败:', error);
                        return null;
                    }
                }

                // 重命名/移动文件夹时如果直接拿懒加载占位对象去 saveTheme，会把磁盘上的真实
                // 主题文件覆盖成空壳，造成数据丢失。这里如果发现是占位对象，就强制取回完整数据后再继续。
                async function resolveFullTheme(themeObject) {
                    if (themeObject && themeObject.__baibaokuLazyTheme === true) {
                        const full = await fetchFullThemeFromServer(themeObject.name);
                        if (full) return full;
                    }
                    return themeObject;
                }

                // ST 原生的 power-user.js 里那个私有 themes 数组只在开机时加载一次，
                // 懒加载优化下除了"当前主题"和"第一个主题"以外全是占位对象，
                // 终身不会自己更新。以前每次操作完都要刷新页面，刚好顺便把"当前主题"
                // 重新填成完整数据，掩盖了这个问题；现在不刷新了，切到任何其他主题
                // 都会拿到占位对象，导致 applyTheme 啥也不套用（css 看起来"没了"/卡在上一个主题）。
                // 所以这里在每次"切换主题"之前，都主动把目标主题的完整数据塞进原生缓存。
                async function ensureNativeThemeFresh(themeName) {
                    if (!themeName) return;
                    if (typeof window.baibaokuHydrateTheme === 'function') {
                        const full = await fetchFullThemeFromServer(themeName);
                        if (full) {
                            window.baibaokuHydrateTheme(full);
                        }
                        return;
                    }
                    // 标准酒馆环境（无 baibaoku）：若点击的是刚批量导入或刚改名/移组的新主题，直接注入并套用完整主题属性与 CSS，无需刷新网页！
                    if (sessionLiveThemes.has(themeName)) {
                        await applySessionLiveThemeToTavern(themeName);
                    }
                }

                // 如果被改名/删除的主题正是当前生效的主题，同步刷新原生 power_user.theme，
                // 否则刷新页面后会尝试套用一个已经不存在的旧主题名
                function reapplyIfActiveThemeChanged(oldName, newName) {
                    if (!powerUserSettings || powerUserSettings.theme !== oldName) return;
                    if (newName) {
                        powerUserSettings.theme = newName;
                        if (typeof window.baibaokuApplyNativeTheme === 'function') {
                            window.baibaokuApplyNativeTheme(newName);
                        }
                    }
                    saveSettingsDebounced();
                }

                function getTagsFromThemeName(themeName) {
                    const tags = [];
                    const tagRegex = /\[(.*?)\]/g;
                    let match;
                    while ((match = tagRegex.exec(themeName)) !== null) {
                        if (match[1].trim()) tags.push(match[1].trim());
                    }
                    if (tags.length === 0) tags.push('未分类');
                    return tags;
                }

                /** 返回主题文件夹，顺序与主题管理面板保持一致。 */
                function getRandomThemeCategories() {
                    const categories = new Set(
                        Array.from(originalSelect.options)
                            .filter(option => option.value)
                            .flatMap(option => getTagsFromThemeName(option.value)),
                    );
                    const savedOrder = loadJSON(CATEGORY_ORDER_KEY, []);
                    const ordered = savedOrder.filter(category => categories.has(category) && category !== '未分类');
                    const newCategories = Array.from(categories)
                        .filter(category => category !== '未分类' && !ordered.includes(category))
                        .sort((a, b) => a.localeCompare(b, 'zh-CN'));
                    return [
                        ...ordered,
                        ...newCategories,
                        ...(categories.has('未分类') ? ['未分类'] : []),
                    ];
                }

                /**
                 * 获取与主题管理面板一致的分类数据。
                 * 有多个标签的主题会同时显示在各个标签分组中，方便按任一分类查找。
                 */
                function getThemeBindingCategories() {
                    const themes = Array.from(originalSelect.options)
                        .filter(option => option.value)
                        .map(option => {
                            const value = option.value;
                            return {
                                value,
                                display: value.replace(/\[.*?\]/g, '').trim() || value,
                                tags: getTagsFromThemeName(value),
                            };
                        });
                    const favoritesForBinding = new Set(loadJSON(FAVORITES_KEY, []));
                    const allCategories = new Set(themes.flatMap(theme => theme.tags));
                    const savedOrder = loadJSON(CATEGORY_ORDER_KEY, []);
                    const savedOrderSet = new Set(savedOrder);
                    const newCategories = Array.from(allCategories)
                        .filter(category => !savedOrderSet.has(category) && category !== '未分类')
                        .sort((a, b) => a.localeCompare(b, 'zh-CN'));
                    const categoryOrder = [
                        ...savedOrder.filter(category => allCategories.has(category)),
                        ...newCategories,
                    ];
                    const categoryOrderMap = new Map(categoryOrder.map((category, index) => [category, index]));
                    const normalCategories = Array.from(allCategories)
                        .filter(category => category !== '未分类')
                        .sort((a, b) => (categoryOrderMap.get(a) ?? Infinity) - (categoryOrderMap.get(b) ?? Infinity));
                    const categories = [];

                    if (favoritesForBinding.size > 0) {
                        categories.push({
                            name: '⭐ 收藏夹',
                            themes: themes.filter(theme => favoritesForBinding.has(theme.value)),
                        });
                    }
                    normalCategories.forEach(category => {
                        categories.push({
                            name: category,
                            themes: themes.filter(theme => theme.tags.includes(category)),
                        });
                    });
                    if (allCategories.has('未分类')) {
                        categories.push({
                            name: '未分类',
                            themes: themes.filter(theme => theme.tags.includes('未分类')),
                        });
                    }

                    return categories;
                }

                /**
                 * 构建可展开/收起的角色绑定主题选择器。
                 * 折叠状态与主题管理面板共用，便于在两个入口之间保持一致。
                 */
                function createThemeBindingPicker(currentValue, onChange) {
                    const root = document.createElement('div');
                    root.id = 'theme-binding-picker';
                    root.className = 'theme-binding-picker';

                    const search = document.createElement('input');
                    search.type = 'search';
                    search.className = 'text_pole theme-binding-search';
                    search.placeholder = '搜索美化主题...';
                    search.setAttribute('aria-label', '搜索美化主题');

                    const options = document.createElement('div');
                    options.className = 'theme-binding-options';
                    root.append(search, options);

                    const hasCurrentValue = getThemeBindingCategories().some(({ themes }) =>
                        themes.some(theme => theme.value === currentValue),
                    );
                    let selectedValue = hasCurrentValue ? currentValue : '';
                    const manuallyCollapsedCategories = new Set();

                    // 不使用 button，避免用户主题对所有 button 的全局样式影响弹窗内的行高与布局。
                    const createInteractiveRow = (className, label, onActivate) => {
                        const row = document.createElement('div');
                        row.className = className;
                        row.setAttribute('role', 'button');
                        row.tabIndex = 0;
                        row.setAttribute('aria-label', label);
                        row.addEventListener('click', onActivate);
                        row.addEventListener('keydown', event => {
                            if (event.key !== 'Enter' && event.key !== ' ') return;
                            event.preventDefault();
                            onActivate();
                        });
                        return row;
                    };

                    const setFolderCollapsed = (categoryName, isCollapsed) => {
                        const collapsedFolders = new Set(loadJSON(COLLAPSED_FOLDERS_KEY, []));
                        if (isCollapsed) {
                            collapsedFolders.add(categoryName);
                        } else {
                            collapsedFolders.delete(categoryName);
                        }
                        saveJSON(COLLAPSED_FOLDERS_KEY, [...collapsedFolders]);
                    };

                    const render = () => {
                        const keyword = search.value.trim().toLocaleLowerCase('zh-CN');
                        const collapsedFolders = new Set(loadJSON(COLLAPSED_FOLDERS_KEY, []));
                        options.replaceChildren();

                        const unbindButton = createInteractiveRow(
                            'theme-binding-option theme-binding-unbind',
                            '取消美化绑定',
                            () => {
                                selectedValue = '';
                                manuallyCollapsedCategories.clear();
                                onChange(selectedValue);
                                render();
                            },
                        );
                        unbindButton.textContent = '— 无绑定 —';
                        unbindButton.classList.toggle('selected', !selectedValue);
                        options.appendChild(unbindButton);

                        getThemeBindingCategories().forEach(({ name, themes }) => {
                            const matchedThemes = keyword
                                ? themes.filter(theme => `${theme.display} ${theme.value}`.toLocaleLowerCase('zh-CN').includes(keyword))
                                : themes;
                            if (matchedThemes.length === 0) return;

                            const containsSelection = themes.some(theme => theme.value === selectedValue);
                            const isCollapsed = keyword
                                ? false
                                : collapsedFolders.has(name) && (!containsSelection || manuallyCollapsedCategories.has(name));
                            const group = document.createElement('section');
                            group.className = 'theme-binding-group';

                            const header = createInteractiveRow(
                                'theme-binding-group-header',
                                `展开或收起分类：${name}`,
                                () => {
                                    const nextCollapsed = !list.hidden;
                                    setFolderCollapsed(name, nextCollapsed);
                                    if (nextCollapsed) {
                                        manuallyCollapsedCategories.add(name);
                                    } else {
                                        manuallyCollapsedCategories.delete(name);
                                    }
                                    list.hidden = nextCollapsed;
                                    header.setAttribute('aria-expanded', String(!nextCollapsed));
                                    icon.className = `fa-solid fa-chevron-${nextCollapsed ? 'right' : 'down'}`;
                                },
                            );
                            header.setAttribute('aria-expanded', String(!isCollapsed));
                            const label = document.createElement('span');
                            label.textContent = name;
                            const meta = document.createElement('span');
                            meta.className = 'theme-binding-group-meta';
                            meta.textContent = `${matchedThemes.length}`;
                            const icon = document.createElement('i');
                            icon.className = `fa-solid fa-chevron-${isCollapsed ? 'right' : 'down'}`;
                            header.append(label, meta, icon);

                            const list = document.createElement('div');
                            list.className = 'theme-binding-group-list';
                            list.hidden = isCollapsed;
                            matchedThemes.forEach(theme => {
                                const button = createInteractiveRow(
                                    'theme-binding-option',
                                    `选择美化：${theme.display}`,
                                    () => {
                                        selectedValue = theme.value;
                                        manuallyCollapsedCategories.clear();
                                        onChange(selectedValue);
                                        render();
                                    },
                                );
                                button.className = 'theme-binding-option';
                                button.textContent = theme.display;
                                button.title = theme.value;
                                button.classList.toggle('selected', theme.value === selectedValue);
                                list.appendChild(button);
                            });

                            group.append(header, list);
                            options.appendChild(group);
                        });
                    };

                    search.addEventListener('input', render);
                    render();
                    return root;
                }

                const originalContainer = originalSelect.parentElement;
                if (!originalContainer) return;
                originalSelect.style.display = 'none';

                const managerPanel = document.createElement('div');
                managerPanel.id = 'theme-manager-panel';
                managerPanel.innerHTML = `
                    <div id="theme-manager-header">
                        <h4>🎨 主题美化管理</h4>
                        <div id="native-buttons-container"></div>
                        <div id="theme-manager-toggle-icon" class="fa-solid fa-chevron-down"></div>
                    </div>
                    <div id="theme-manager-content">
                        <div id="tm-current-theme-bar" class="tm-current-theme-bar" aria-live="polite">
                            <div class="tm-current-theme-main">
                                <div class="tm-current-theme-topline">
                                    <span class="tm-current-theme-badge">当前使用</span>
                                    <span id="tm-current-theme-name" class="tm-current-theme-name" title="">未选择</span>
                                </div>
                                <div id="tm-current-theme-tags" class="tm-current-theme-tags"></div>
                            </div>
                            <div class="tm-current-theme-actions">
                                <button id="tm-current-link-bg-btn" type="button" class="tm-current-action-btn" title="为当前主题绑定/更换/解绑背景图" aria-label="关联背景图">🔗</button>
                                <button id="tm-current-fav-btn" type="button" class="tm-current-action-btn" title="收藏/取消收藏当前主题" aria-label="收藏或取消收藏当前主题">☆</button>
                                <button id="tm-current-locate-btn" type="button" class="tm-current-action-btn" title="在列表或预览页中展开并定位当前主题" aria-label="定位当前主题">📍</button>
                                <button id="tm-current-preview-btn" type="button" class="tm-current-action-btn" title="抓拍或管理当前主题预览图" aria-label="管理当前主题预览图">📷</button>
                                <button id="tm-font-lock-btn" type="button" class="tm-current-action-btn" title="固定聊天消息正文字号与字形视觉补偿（不影响输入框与界面菜单）" aria-label="聊天正文字号固定">🔤</button>
                                <button id="tm-opaque-shield-btn" type="button" class="tm-current-action-btn" title="界面防透底护眼开关（防止设置抽屉、背景页与扩展菜单透明透出主页文字）" aria-label="界面防透底开关">🛡️</button>
                                <button id="tm-preview-settings-btn" type="button" class="tm-current-action-btn" title="自动抓拍开关与预览图缓存管理" aria-label="预览图缓存设置">⚙️</button>
                            </div>
                        </div>
                        <div class="theme-manager-actions">
                            <div class="tm-search-row">
                                <input type="search" id="theme-search-box" placeholder="🔍 搜索主题...">
                                <div class="theme-view-switch">
                                    <button id="theme-gallery-toggle-btn" class="menu_button" type="button" title="切换为方块缩略图预览" aria-label="切换为方块缩略图预览"><i class="fa-solid fa-table-cells"></i><span>预览</span></button>
                                </div>
                            </div>
                            <div class="tm-button-grid">
                                <button id="random-theme-btn" class="menu_button" title="随机应用一个主题">🎲 随机</button>
                                <button id="day-night-profile-btn" class="menu_button" title="配置日夜自动切换">🌗 日夜切换</button>
                                <button id="batch-edit-btn" class="menu_button" title="进入/退出批量编辑模式">🔧 批量编辑</button>
                                <button id="batch-import-btn" class="menu_button" title="从文件批量导入主题">📂 批量导入</button>
                                <button id="reorder-mode-btn" class="menu_button" title="调整文件夹顺序">🔄 调整顺序</button>
                                <button id="expand-all-btn" class="menu_button" title="展开所有文件夹">全部展开</button>
                                <button id="collapse-all-btn" class="menu_button" title="折叠所有文件夹">全部折叠</button>
                                <button id="tm-export-settings-btn" class="menu_button" title="导出一个包含所有插件设置的配置文件，用于在不同设备间同步。">📤 导出配置</button>
                                <button id="tm-import-settings-btn" class="menu_button" title="从配置文件中导入插件设置。">📥 导入配置</button>
                            </div>
                        </div>
                        <div id="tm-group-mode-bar" class="tm-group-mode-bar" aria-label="主题分组维度切换">
                            <div class="tm-group-mode-tabs">
                                <button type="button" class="tm-group-tab selected" data-group-mode="custom" title="按主题原有文件夹标签分组">📁 原有分组</button>
                                <button type="button" class="tm-group-tab" data-group-mode="color" title="自动识别「主题 + 绑定背景图」整体颜色分组">🎨 按色系</button>
                            </div>
                            <div id="tm-color-granularity-box" class="tm-color-granularity-box" style="display:none;">
                                <span id="tm-color-scan-status" class="tm-color-scan-status" hidden></span>
                                <div class="tm-granularity-pill">
                                    <button type="button" class="tm-gran-btn" data-color-gran="6" title="粗略按 6 大色系归类">6色</button>
                                    <button type="button" class="tm-gran-btn selected" data-color-gran="12" title="详细按 12 色系归类">12色</button>
                                </div>
                                <button type="button" id="tm-recalc-colors-btn" class="tm-recalc-colors-btn" title="重新识别全部主题与绑定背景图的整体颜色">🔄</button>
                            </div>
                        </div>
                        <div id="batch-actions-bar" style="display:none;" data-mode="theme">
                            <button id="batch-add-tag-btn">➕ 添加标签</button>
                            <button id="batch-move-tag-btn">➡️ 移动到分类</button>
                            <button id="batch-delete-tag-btn">❌ 移除标签</button>
                            <button id="batch-dissolve-btn">🗂️ 解散选中文件夹</button> 
                            <button id="batch-delete-btn">🗑️ 删除选中</button>
                        </div>
                        <div class="theme-content"></div>
                    </div>`;
                originalContainer.prepend(managerPanel);
                
                const nativeButtonsContainer = managerPanel.querySelector('#native-buttons-container');
                nativeButtonsContainer.appendChild(updateButton);
                nativeButtonsContainer.appendChild(saveAsButton);
                
                const header = managerPanel.querySelector('#theme-manager-header');
                const content = managerPanel.querySelector('#theme-manager-content');
                const toggleIcon = managerPanel.querySelector('#theme-manager-toggle-icon');
                const batchEditBtn = managerPanel.querySelector('#batch-edit-btn');
                const batchActionsBar = managerPanel.querySelector('#batch-actions-bar');
                const contentWrapper = managerPanel.querySelector('.theme-content');
                const searchBox = managerPanel.querySelector('#theme-search-box');
                const randomBtn = managerPanel.querySelector('#random-theme-btn');
                const dayNightProfileBtn = managerPanel.querySelector('#day-night-profile-btn');
                const batchImportBtn = managerPanel.querySelector('#batch-import-btn');
                const reorderModeBtn = managerPanel.querySelector('#reorder-mode-btn');
                const expandAllBtn = managerPanel.querySelector('#expand-all-btn');
                const collapseAllBtn = managerPanel.querySelector('#collapse-all-btn');
                const galleryToggleBtn = managerPanel.querySelector('#theme-gallery-toggle-btn');
                const currentThemeNameEl = managerPanel.querySelector('#tm-current-theme-name');
                const currentThemeTagsEl = managerPanel.querySelector('#tm-current-theme-tags');
                const currentLinkBgBtn = managerPanel.querySelector('#tm-current-link-bg-btn');
                const currentFavBtn = managerPanel.querySelector('#tm-current-fav-btn');
                const currentLocateBtn = managerPanel.querySelector('#tm-current-locate-btn');
                const currentPreviewBtn = managerPanel.querySelector('#tm-current-preview-btn');
                const fontLockBtn = managerPanel.querySelector('#tm-font-lock-btn');
                const opaqueShieldBtn = managerPanel.querySelector('#tm-opaque-shield-btn');
                const previewSettingsBtn = managerPanel.querySelector('#tm-preview-settings-btn');
                const groupModeBar = managerPanel.querySelector('#tm-group-mode-bar');
                const colorGranularityBox = managerPanel.querySelector('#tm-color-granularity-box');
                const colorScanStatusEl = managerPanel.querySelector('#tm-color-scan-status');
                const recalcColorsBtn = managerPanel.querySelector('#tm-recalc-colors-btn');

                const fileInput = document.createElement('input');
                fileInput.type = 'file';
                fileInput.multiple = true;
                fileInput.accept = '.json';
                fileInput.style.display = 'none';
                document.body.appendChild(fileInput);

                // VVVVVVVVVVVV 新增代码 VVVVVVVVVVVV -->
                const settingsFileInput = document.createElement('input');
                settingsFileInput.type = 'file';
                settingsFileInput.accept = '.json';
                settingsFileInput.style.display = 'none';
                document.body.appendChild(settingsFileInput);
                // ^^^^^^^^^^^^ 新增代码 ^^^^^^^^^^^^ -->

                const previewImageFileInput = document.createElement('input');
                previewImageFileInput.type = 'file';
                previewImageFileInput.accept = 'image/*';
                previewImageFileInput.style.display = 'none';
                document.body.appendChild(previewImageFileInput);
                let pendingPreviewThemeName = null;

                const previewBackupFileInput = document.createElement('input');
                previewBackupFileInput.type = 'file';
                previewBackupFileInput.accept = '.json';
                previewBackupFileInput.style.display = 'none';
                document.body.appendChild(previewBackupFileInput);

                let favorites = loadJSON(FAVORITES_KEY, []);
                let allThemeObjects = [];
                let isBatchEditMode = false;
                let selectedForBatch = new Set();
                let selectedFoldersForBatch = new Set();
                let themeBackgroundBindings = loadJSON(THEME_BACKGROUND_BINDINGS_KEY, {});
                let randomCategory = loadJSON(RANDOM_CATEGORY_KEY, '');
                let randomClickTimer = null;
                let lastRandomTouchAt = 0;
                let suppressRandomClickUntil = 0;
                let themeViewMode = loadJSON(THEME_VIEW_MODE_KEY, 'folders') === 'gallery' ? 'gallery' : 'folders';
                let galleryCategoryFilter = loadJSON(THEME_GALLERY_FILTER_KEY, '__all__');
                let galleryPage = 1;
                let galleryPageSize = Number(loadJSON(THEME_GALLERY_PAGE_SIZE_KEY, 8));
                if (!GALLERY_PAGE_SIZES.includes(galleryPageSize)) galleryPageSize = 8;
                let gallerySearchTimer = null;
                let autoCapturePreview = loadJSON(AUTO_CAPTURE_PREVIEW_KEY, true) !== false;
                let themeGroupMode = loadJSON(THEME_GROUP_MODE_KEY, 'custom') === 'color' ? 'color' : 'custom';
                let colorGranularity = Number(loadJSON(THEME_COLOR_GRANULARITY_KEY, 12)) === 6 ? 6 : 12;
                let galleryColorFilter = loadJSON(THEME_GALLERY_COLOR_FILTER_KEY, '__all__');
                let opaquePanelsEnabled = loadJSON(OPAQUE_PANELS_KEY, true) !== false;
                let chatFontLockEnabled = loadJSON(CHAT_FONT_LOCK_ENABLED_KEY, true) !== false;
                let chatFontBasePx = Math.min(26, Math.max(11, Number(loadJSON(CHAT_FONT_BASE_PX_KEY, 15.5)) || 15.5));
                let chatFontAutoComp = loadJSON(CHAT_FONT_AUTO_COMP_KEY, true) !== false;
                let chatFontLineHeight = Math.min(2.2, Math.max(1.3, Number(loadJSON(CHAT_FONT_LINE_HEIGHT_KEY, 1.68)) || 1.68));
                let chatFontThemeOffsets = loadJSON(CHAT_FONT_THEME_OFFSETS_KEY, {});
                if (!chatFontThemeOffsets || typeof chatFontThemeOffsets !== 'object' || Array.isArray(chatFontThemeOffsets)) {
                    chatFontThemeOffsets = {};
                }
                let isScanningThemeColors = false;
                let colorScanRunId = 0;

                function updateRandomButton() {
                    const scopeName = randomCategory || '全部美化';
                    randomBtn.title = `随机应用${scopeName}（双击选择分类）`;
                    randomBtn.setAttribute('aria-label', randomBtn.title);
                    randomBtn.classList.toggle('category-filter-active', Boolean(randomCategory));
                }

                async function applyRandomTheme() {
                    const themes = Array.from(originalSelect.options)
                        .filter(option => option.value)
                        .map(option => ({ name: option.value, tags: getTagsFromThemeName(option.value) }));
                    const availableCategories = new Set(getRandomThemeCategories());

                    if (randomCategory && !availableCategories.has(randomCategory)) {
                        randomCategory = '';
                        saveJSON(RANDOM_CATEGORY_KEY, randomCategory);
                        updateRandomButton();
                        toastr.info('原先选择的随机分类已不存在，已恢复为全部随机。');
                    }

                    const candidates = randomCategory
                        ? themes.filter(theme => theme.tags.includes(randomCategory))
                        : themes;
                    if (candidates.length === 0) {
                        toastr.info('没有可随机应用的美化主题。');
                        return;
                    }

                    const randomThemeName = candidates[Math.floor(Math.random() * candidates.length)].name;
                    await ensureNativeThemeFresh(randomThemeName);
                    originalSelect.value = randomThemeName;
                    originalSelect.dispatchEvent(new Event('change'));
                    const disp = randomThemeName.replace(/\[.*?\]/g, '').trim() || randomThemeName;
                    toastr.info(`🎲 已随机切换至：${disp}`);
                }

                async function chooseRandomCategory() {
                    const categories = getRandomThemeCategories();
                    const picker = document.createElement('div');
                    picker.className = 'random-category-picker';
                    picker.innerHTML = '<h4>随机美化范围</h4><p>选择后，单击“随机”只会从该分类抽取；选择“全部美化”即可恢复全局随机。</p>';

                    const select = document.createElement('select');
                    select.className = 'text_pole';
                    select.setAttribute('aria-label', '随机美化分类');
                    const allOption = new Option('全部美化（全局随机）', '');
                    select.add(allOption);
                    categories.forEach(category => select.add(new Option(category, category)));
                    select.value = categories.includes(randomCategory) ? randomCategory : '';
                    picker.appendChild(select);

                    const confirmed = await callGenericPopup(picker, POPUP_TYPE.CONFIRM, '', {
                        okButton: '确定',
                        cancelButton: '取消',
                    });
                    if (!confirmed) return;

                    randomCategory = select.value;
                    saveJSON(RANDOM_CATEGORY_KEY, randomCategory);
                    updateRandomButton();
                    toastr.success(randomCategory ? `随机范围已设为「${randomCategory}」。` : '随机范围已设为全部美化。');
                }

                function normalizeDayNightProfiles(value) {
                    if (!Array.isArray(value)) return [];
                    return value.filter(profile =>
                        profile
                        && typeof profile.id === 'string'
                        && typeof profile.name === 'string'
                        && typeof profile.dayTheme === 'string'
                        && typeof profile.nightTheme === 'string',
                    );
                }

                let dayNightProfiles = normalizeDayNightProfiles(loadJSON(DAY_NIGHT_PROFILES_KEY, []));
                let activeDayNightProfileId = loadJSON(ACTIVE_DAY_NIGHT_PROFILE_KEY, '');
                const systemThemeMediaQuery = typeof window.matchMedia === 'function'
                    ? window.matchMedia('(prefers-color-scheme: dark)')
                    : null;

                // macOS 通常会即时触发 MediaQueryList 的 change；iOS Safari/PWA 偶尔会在回到前台后才刷新。
                // 每次读取都新建查询，避免使用后台冻结前的旧 MediaQueryList 状态。
                function isSystemDarkMode() {
                    return typeof window.matchMedia === 'function'
                        ? window.matchMedia('(prefers-color-scheme: dark)').matches
                        : false;
                }

                function getActiveDayNightProfile() {
                    return dayNightProfiles.find(profile => profile.id === activeDayNightProfileId) || null;
                }

                function updateDayNightProfileButton() {
                    const profile = getActiveDayNightProfile();
                    const status = profile
                        ? `已启用「${profile.name}」；当前按系统${isSystemDarkMode() ? '夜间' : '日间'}模式切换`
                        : '未启用；点击配置日夜自动切换';
                    dayNightProfileBtn.title = status;
                    dayNightProfileBtn.setAttribute('aria-label', status);
                    dayNightProfileBtn.classList.toggle('day-night-profile-active', Boolean(profile));
                }

                function findOptionWithTagFallback(selectEl, targetTheme) {
                    if (!selectEl || !targetTheme) return null;
                    const exact = findSelectOptionByValue(selectEl, targetTheme);
                    if (exact) return { option: exact, healedName: null };
                    const targetBase = stripThemeTagsBase(targetTheme).toLowerCase();
                    if (!targetBase) return null;
                    const candidates = Array.from(selectEl.options)
                        .filter(opt => opt.value && stripThemeTagsBase(opt.value).toLowerCase() === targetBase);
                    if (candidates.length === 1) {
                        return { option: candidates[0], healedName: candidates[0].value };
                    }
                    return null;
                }

                const LAST_DAY_NIGHT_MODE_KEY = 'themeManager_lastDayNightSystemMode';
                let lastObservedSystemMode = '';
                try {
                    lastObservedSystemMode = localStorage.getItem(LAST_DAY_NIGHT_MODE_KEY) || '';
                } catch (_e) { /* ignore */ }
                if (lastObservedSystemMode !== 'dark' && lastObservedSystemMode !== 'light') {
                    lastObservedSystemMode = isSystemDarkMode() ? 'dark' : 'light';
                    try { localStorage.setItem(LAST_DAY_NIGHT_MODE_KEY, lastObservedSystemMode); } catch (_e) { /* ignore */ }
                }

                function recordCurrentSystemModeAsHandled() {
                    lastObservedSystemMode = isSystemDarkMode() ? 'dark' : 'light';
                    try { localStorage.setItem(LAST_DAY_NIGHT_MODE_KEY, lastObservedSystemMode); } catch (_e) { /* ignore */ }
                }

                async function applyActiveDayNightProfile({ manualTrigger = false } = {}) {
                    const profile = getActiveDayNightProfile();
                    if (!profile) return;

                    // 后台自动检测系统日夜跨越时，若该 Profile 日间与夜间设成了同一个默认主题，绝不强行打断用户当前手动选用的美化
                    if (!manualTrigger && profile.dayTheme === profile.nightTheme) {
                        recordCurrentSystemModeAsHandled();
                        return;
                    }

                    const isDark = isSystemDarkMode();
                    recordCurrentSystemModeAsHandled();
                    let targetTheme = isDark ? profile.nightTheme : profile.dayTheme;
                    const resolvedOpt = findOptionWithTagFallback(originalSelect, targetTheme);
                    if (!resolvedOpt) {
                        toastr.warning(`日夜 Profile「${profile.name}」引用的主题不存在，已暂停自动切换。`);
                        return;
                    }
                    if (resolvedOpt.healedName) {
                        if (isDark) profile.nightTheme = resolvedOpt.healedName;
                        else profile.dayTheme = resolvedOpt.healedName;
                        targetTheme = resolvedOpt.healedName;
                        saveDayNightProfiles();
                    }
                    if (originalSelect.value === targetTheme) return;

                    try {
                        await ensureNativeThemeFresh(targetTheme);
                        originalSelect.value = targetTheme;
                        originalSelect.dispatchEvent(new Event('change'));
                    } catch (error) {
                        console.error('应用日夜主题失败:', error);
                        toastr.error(`切换日夜主题失败：${error.message}`);
                    }
                }

                function saveDayNightProfiles() {
                    saveJSON(DAY_NIGHT_PROFILES_KEY, dayNightProfiles);
                    saveJSON(ACTIVE_DAY_NIGHT_PROFILE_KEY, activeDayNightProfileId);
                    updateDayNightProfileButton();
                }

                // ===================== 核心修复：主题改名 / 文件夹改名 / 背景图改名 全量关联同步与自愈 =====================
                async function migrateThemeIdentity(oldName, newName) {
                    if (!oldName || !newName || oldName === newName) return;

                    // 1. 迁移 IndexedDB 预览图（含手动上传、粘贴与自动抓拍）
                    await renameThemePreviewImage(oldName, newName);

                    // 2. 迁移收藏夹
                    if (favorites.includes(oldName)) {
                        favorites = Array.from(new Set(favorites.map(f => (f === oldName ? newName : f))));
                        saveJSON(FAVORITES_KEY, favorites);
                    }

                    // 3. 迁移主题关联的背景图绑定
                    if (Object.prototype.hasOwnProperty.call(themeBackgroundBindings, oldName)) {
                        if (!Object.prototype.hasOwnProperty.call(themeBackgroundBindings, newName)) {
                            themeBackgroundBindings[newName] = themeBackgroundBindings[oldName];
                        }
                        delete themeBackgroundBindings[oldName];
                        saveJSON(THEME_BACKGROUND_BINDINGS_KEY, themeBackgroundBindings);
                    }

                    // 4. 迁移所有角色卡绑定的该主题名
                    const charBindings = loadJSON(CHARACTER_THEME_BINDINGS_KEY, {});
                    let charChanged = false;
                    for (const chKey of Object.keys(charBindings)) {
                        if (charBindings[chKey] === oldName) {
                            charBindings[chKey] = newName;
                            charChanged = true;
                        }
                    }
                    if (charChanged) {
                        saveJSON(CHARACTER_THEME_BINDINGS_KEY, charBindings);
                    }

                    // 5. 迁移日夜自动切换 Profile 中引用的该主题名
                    let dnChanged = false;
                    dayNightProfiles.forEach(profile => {
                        if (profile.dayTheme === oldName) {
                            profile.dayTheme = newName;
                            dnChanged = true;
                        }
                        if (profile.nightTheme === oldName) {
                            profile.nightTheme = newName;
                            dnChanged = true;
                        }
                    });
                    if (dnChanged) {
                        saveDayNightProfiles();
                    }

                    // 6. 迁移持久化离线配色摘要与清理内存缓存键
                    if (Object.prototype.hasOwnProperty.call(persistedPaletteSummaries, oldName)) {
                        if (!Object.prototype.hasOwnProperty.call(persistedPaletteSummaries, newName)) {
                            persistedPaletteSummaries[newName] = persistedPaletteSummaries[oldName];
                        }
                        delete persistedPaletteSummaries[oldName];
                        queueSavePaletteSummaries();
                    }
                    if (typeof chatFontThemeOffsets !== 'undefined' && chatFontThemeOffsets && Object.prototype.hasOwnProperty.call(chatFontThemeOffsets, oldName)) {
                        if (!Object.prototype.hasOwnProperty.call(chatFontThemeOffsets, newName)) {
                            chatFontThemeOffsets[newName] = chatFontThemeOffsets[oldName];
                        }
                        delete chatFontThemeOffsets[oldName];
                        saveJSON(CHAT_FONT_THEME_OFFSETS_KEY, chatFontThemeOffsets);
                    }
                    if (typeof themeColorCache !== 'undefined' && themeColorCache && Object.prototype.hasOwnProperty.call(themeColorCache, oldName)) {
                        if (!Object.prototype.hasOwnProperty.call(themeColorCache, newName)) {
                            themeColorCache[newName] = themeColorCache[oldName];
                        }
                        delete themeColorCache[oldName];
                        queueSaveThemeColorCache();
                    }
                    for (const cacheKey of Array.from(resolvedThemePaletteCache.keys())) {
                        if (cacheKey.startsWith(`${oldName}::`)) {
                            resolvedThemePaletteCache.delete(cacheKey);
                        }
                    }
                }

                function migrateFolderIdentity(oldFolderName, newFolderName) {
                    if (!oldFolderName) return;
                    const cleanNew = newFolderName ? sanitizeTagText(newFolderName) : '';

                    // 1. 保持文件夹原排序位置不变（解散时移除）
                    let categoryOrder = loadJSON(CATEGORY_ORDER_KEY, []);
                    if (categoryOrder.includes(oldFolderName)) {
                        if (cleanNew) {
                            categoryOrder = Array.from(new Set(categoryOrder.map(c => (c === oldFolderName ? cleanNew : c))));
                        } else {
                            categoryOrder = categoryOrder.filter(c => c !== oldFolderName);
                        }
                        saveJSON(CATEGORY_ORDER_KEY, categoryOrder);
                    }

                    // 2. 保持文件夹折叠/展开状态不变
                    let collapsedFolders = loadJSON(COLLAPSED_FOLDERS_KEY, []);
                    if (collapsedFolders.includes(oldFolderName)) {
                        if (cleanNew) {
                            collapsedFolders = Array.from(new Set(collapsedFolders.map(c => (c === oldFolderName ? cleanNew : c))));
                        } else {
                            collapsedFolders = collapsedFolders.filter(c => c !== oldFolderName);
                        }
                        saveJSON(COLLAPSED_FOLDERS_KEY, collapsedFolders);
                    }

                    // 3. 同步随机分类锁定范围
                    if (randomCategory === oldFolderName) {
                        randomCategory = cleanNew;
                        saveJSON(RANDOM_CATEGORY_KEY, randomCategory);
                        updateRandomButton();
                    }

                    // 4. 同步方块预览模式当前分类筛选
                    if (galleryCategoryFilter === oldFolderName) {
                        galleryCategoryFilter = cleanNew || '__all__';
                        saveJSON(THEME_GALLERY_FILTER_KEY, galleryCategoryFilter);
                    }
                }

                function migrateBackgroundIdentity(oldBgFile, newBgFile, { notify = true } = {}) {
                    if (!oldBgFile || !newBgFile || oldBgFile === newBgFile) return false;
                    let updatedCount = 0;
                    for (const themeKey of Object.keys(themeBackgroundBindings)) {
                        if (themeBackgroundBindings[themeKey] === oldBgFile) {
                            themeBackgroundBindings[themeKey] = newBgFile;
                            updatedCount++;
                        }
                    }
                    if (updatedCount > 0) {
                        saveJSON(THEME_BACKGROUND_BINDINGS_KEY, themeBackgroundBindings);
                        resolvedThemePaletteCache.clear();
                        if (typeof themeColorCache !== 'undefined' && themeColorCache) {
                            for (const tk of Object.keys(themeBackgroundBindings)) {
                                if (themeBackgroundBindings[tk] === newBgFile && themeColorCache[tk]) {
                                    themeColorCache[tk].sig = typeof buildThemeColorSignature === 'function' ? buildThemeColorSignature(tk) : '';
                                }
                            }
                            if (typeof queueSaveThemeColorCache === 'function') queueSaveThemeColorCache();
                        }
                        if (notify) {
                            toastr.info(`背景图改名已自动同步更新 ${updatedCount} 个关联主题：${newBgFile}`);
                        }
                        if (themeViewMode === 'gallery') {
                            redrawThemeGallery();
                        }
                        return true;
                    }
                    return false;
                }

                function findBoundBackgroundElementWithAutoHeal(boundBg) {
                    if (!boundBg) return null;
                    const escapedBg = cssEscapeSafe(boundBg);
                    const exactEl = document.querySelector(`#bg_menu_content .bg_example[bgfile="${escapedBg}"], #bg_custom_content .bg_example[bgfile="${escapedBg}"]`);
                    if (exactEl) return exactEl;

                    const allBgEls = Array.from(document.querySelectorAll('#bg_menu_content .bg_example[bgfile], #bg_custom_content .bg_example[bgfile]'));
                    if (allBgEls.length === 0) return null; // 背景抽屉尚未加载时不误判

                    const normBase = (f) => String(f ?? '').replace(/\[.*?\]/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
                    const targetLower = boundBg.toLowerCase();
                    const targetBase = normBase(boundBg);

                    let candidates = allBgEls.filter(el => (el.getAttribute('bgfile') || '').toLowerCase() === targetLower);
                    if (candidates.length !== 1 && targetBase) {
                        candidates = allBgEls.filter(el => normBase(el.getAttribute('bgfile')) === targetBase);
                    }
                    if (candidates.length === 1) {
                        const healedFile = candidates[0].getAttribute('bgfile');
                        if (healedFile && healedFile !== boundBg) {
                            migrateBackgroundIdentity(boundBg, healedFile, { notify: true });
                        }
                        return candidates[0];
                    }
                    return null;
                }

                // 零侵入式背景改名同步：绝不劫持全局 window.fetch（避免与流式对话或背景色彩工坊冲突），
                // 仅在点击原生背景重命名按钮后按需比对一次，并配合切换主题时的去标签基础名自动匹配自愈
                function installBackgroundRenameSync() {
                    const watchContainer = (containerEl) => {
                        if (!containerEl) return;
                        containerEl.addEventListener('click', (e) => {
                            const editBtn = e.target.closest('.bg_example_edit, [title*="重命名"], [title*="Rename"], [aria-label*="重命名"], .st-bgs-rename-btn, [data-action="rename"]');
                            if (!editBtn) return;
                            const bgCard = editBtn.closest('.bg_example[bgfile]');
                            const oldBg = bgCard?.getAttribute('bgfile');
                            if (!oldBg) return;
                            const snapshotBefore = new Set(
                                Array.from(document.querySelectorAll('#bg_menu_content .bg_example[bgfile], #bg_custom_content .bg_example[bgfile]'))
                                    .map(el => el.getAttribute('bgfile')).filter(Boolean),
                            );
                            const checkAfterRename = (attempt = 0) => {
                                const currentNow = new Set(
                                    Array.from(document.querySelectorAll('#bg_menu_content .bg_example[bgfile], #bg_custom_content .bg_example[bgfile]'))
                                        .map(el => el.getAttribute('bgfile')).filter(Boolean),
                                );
                                if (!currentNow.has(oldBg) && !recentlyDeletedBgFiles.has(oldBg)) {
                                    const added = [...currentNow].filter(f => !snapshotBefore.has(f));
                                    if (added.length === 1) {
                                        migrateBackgroundIdentity(oldBg, added[0], { notify: true });
                                        return;
                                    }
                                }
                                if (attempt < 65) setTimeout(() => checkAfterRename(attempt + 1), 900);
                            };
                            setTimeout(() => checkAfterRename(0), 900);
                        }, true);
                    };
                    watchContainer(document.getElementById('bg_menu_content'));
                    watchContainer(document.getElementById('bg_custom_content'));
                }

                installBackgroundRenameSync();

                // 启动与刷新时的孤儿数据自愈：自动找回之前因改文件夹标签而失联的预览图、背景绑定、角色绑定和收藏
                async function autoHealOrphanedPreviewsAndBindings(parsedThemes) {
                    if (!Array.isArray(parsedThemes) || parsedThemes.length === 0) return;
                    const existingSet = new Set(parsedThemes.map(t => t.value));

                    // 构建“去标签基础名 -> 唯一现有主题”索引（若两个不同分类下有同名主题则不强行猜测，确保 100% 安全）
                    const baseCountMap = new Map();
                    const baseToUniqueTheme = new Map();
                    parsedThemes.forEach(t => {
                        const base = stripThemeTagsBase(t.value).toLowerCase();
                        if (!base) return;
                        baseCountMap.set(base, (baseCountMap.get(base) || 0) + 1);
                        baseToUniqueTheme.set(base, t.value);
                    });
                    for (const [base, count] of baseCountMap.entries()) {
                        if (count !== 1) baseToUniqueTheme.delete(base);
                    }
                    if (baseToUniqueTheme.size === 0) return;

                    // 1. 自愈因早期改文件夹/标签而失联的 IndexedDB 预览图
                    const orphanPreviews = [...themesWithPreviewImage].filter(k => !existingSet.has(k));
                    if (orphanPreviews.length > 0) {
                        const orphanBaseCounts = new Map();
                        orphanPreviews.forEach(k => {
                            const b = stripThemeTagsBase(k).toLowerCase();
                            if (b) orphanBaseCounts.set(b, (orphanBaseCounts.get(b) || 0) + 1);
                        });
                        for (const orphanKey of orphanPreviews) {
                            const b = stripThemeTagsBase(orphanKey).toLowerCase();
                            const targetTheme = b && orphanBaseCounts.get(b) === 1 ? baseToUniqueTheme.get(b) : null;
                            if (targetTheme && !themesWithPreviewImage.has(targetTheme)) {
                                await renameThemePreviewImage(orphanKey, targetTheme);
                            }
                        }
                    }

                    // 2. 自愈背景绑定
                    let bgHealed = false;
                    const orphanBgThemes = Object.keys(themeBackgroundBindings).filter(k => !existingSet.has(k));
                    if (orphanBgThemes.length > 0) {
                        const orphanBaseCounts = new Map();
                        orphanBgThemes.forEach(k => {
                            const b = stripThemeTagsBase(k).toLowerCase();
                            if (b) orphanBaseCounts.set(b, (orphanBaseCounts.get(b) || 0) + 1);
                        });
                        for (const orphanKey of orphanBgThemes) {
                            const b = stripThemeTagsBase(orphanKey).toLowerCase();
                            const targetTheme = b && orphanBaseCounts.get(b) === 1 ? baseToUniqueTheme.get(b) : null;
                            if (targetTheme && !Object.prototype.hasOwnProperty.call(themeBackgroundBindings, targetTheme)) {
                                themeBackgroundBindings[targetTheme] = themeBackgroundBindings[orphanKey];
                                delete themeBackgroundBindings[orphanKey];
                                bgHealed = true;
                            }
                        }
                    }
                    if (bgHealed) saveJSON(THEME_BACKGROUND_BINDINGS_KEY, themeBackgroundBindings);

                    // 3. 自愈收藏夹
                    let favHealed = false;
                    const nextFavs = favorites.map(fav => {
                        if (existingSet.has(fav)) return fav;
                        const target = baseToUniqueTheme.get(stripThemeTagsBase(fav).toLowerCase());
                        if (target) {
                            favHealed = true;
                            return target;
                        }
                        return fav;
                    });
                    if (favHealed) {
                        favorites = Array.from(new Set(nextFavs));
                        saveJSON(FAVORITES_KEY, favorites);
                    }

                    // 4. 自愈角色卡绑定
                    const charBindings = loadJSON(CHARACTER_THEME_BINDINGS_KEY, {});
                    let charHealed = false;
                    for (const chKey of Object.keys(charBindings)) {
                        const bound = charBindings[chKey];
                        if (bound && !existingSet.has(bound)) {
                            const target = baseToUniqueTheme.get(stripThemeTagsBase(bound).toLowerCase());
                            if (target) {
                                charBindings[chKey] = target;
                                charHealed = true;
                            }
                        }
                    }
                    if (charHealed) saveJSON(CHARACTER_THEME_BINDINGS_KEY, charBindings);

                    // 5. 自愈日夜切换 Profile
                    let dnHealed = false;
                    dayNightProfiles.forEach(p => {
                        if (p.dayTheme && !existingSet.has(p.dayTheme)) {
                            const target = baseToUniqueTheme.get(stripThemeTagsBase(p.dayTheme).toLowerCase());
                            if (target) { p.dayTheme = target; dnHealed = true; }
                        }
                        if (p.nightTheme && !existingSet.has(p.nightTheme)) {
                            const target = baseToUniqueTheme.get(stripThemeTagsBase(p.nightTheme).toLowerCase());
                            if (target) { p.nightTheme = target; dnHealed = true; }
                        }
                    });
                    if (dnHealed) saveDayNightProfiles();
                }

                async function openDayNightProfileManager() {
                    const popupContent = document.createElement('div');
                    popupContent.className = 'day-night-profile-manager';
                    popupContent.innerHTML = `
                        <div class="day-night-profile-heading">
                            <h4>🌗 日夜切换</h4>
                            <label class="day-night-auto-toggle" title="开启后会按系统外观自动应用当前 Profile">
                                <span>自动切换</span>
                                <input type="checkbox" aria-label="开启自动日夜切换">
                                <span class="day-night-toggle-track" aria-hidden="true"></span>
                            </label>
                        </div>
                        <p class="day-night-system-status">系统当前为${isSystemDarkMode() ? '夜间 / 深色' : '日间 / 浅色'}模式（仅在系统日/夜模式真正跨越切换时自动换肤，平时手动切换任意主题不会被强行切回）。</p>
                    `;

                    const profileSelect = document.createElement('select');
                    profileSelect.className = 'text_pole';
                    profileSelect.setAttribute('aria-label', '正在编辑的日夜 Profile');
                    const nameInput = document.createElement('input');
                    nameInput.type = 'text';
                    nameInput.className = 'text_pole';
                    nameInput.placeholder = 'Profile 名称，例如：默认日夜';
                    const daySelect = document.createElement('select');
                    const nightSelect = document.createElement('select');
                    daySelect.className = 'text_pole';
                    nightSelect.className = 'text_pole';
                    const autoToggle = popupContent.querySelector('.day-night-auto-toggle input');
                    const createActionButton = (text, className = '') => {
                        const button = document.createElement('button');
                        button.type = 'button';
                        button.className = `menu_button ${className}`.trim();
                        button.textContent = text;
                        return button;
                    };
                    const newProfileButton = createActionButton('＋ 新建');
                    const saveProfileButton = createActionButton('保存更改', 'day-night-save-profile');
                    const renameProfileButton = createActionButton('重命名');
                    const deleteProfileButton = createActionButton('删除', 'day-night-delete-profile');
                    const profileActions = document.createElement('div');
                    profileActions.className = 'day-night-profile-actions';
                    profileActions.append(newProfileButton, saveProfileButton, renameProfileButton, deleteProfileButton);

                    const createField = (labelText, control) => {
                        const label = document.createElement('label');
                        label.className = 'day-night-profile-field';
                        const labelTextNode = document.createElement('span');
                        labelTextNode.textContent = labelText;
                        label.append(labelTextNode, control);
                        return label;
                    };

                    popupContent.append(
                        createField('编辑的 Profile', profileSelect),
                        profileActions,
                        createField('Profile 名称', nameInput),
                        createField('☀️ 日间主题', daySelect),
                        createField('🌙 夜间主题', nightSelect),
                    );

                    const themeOptions = Array.from(originalSelect.options)
                        .filter(option => option.value)
                        .map(option => ({ value: option.value, label: option.textContent || option.value }));
                    const populateThemeSelect = (select, selectedTheme) => {
                        select.replaceChildren();
                        themeOptions.forEach(theme => select.add(new Option(theme.label, theme.value)));
                        select.value = themeOptions.some(theme => theme.value === selectedTheme)
                            ? selectedTheme
                            : (themeOptions[0]?.value || '');
                    };
                    let selectedProfileId = getActiveDayNightProfile()?.id || dayNightProfiles[0]?.id || '';
                    let isCreatingProfile = false;
                    const getSelectedProfile = () => dayNightProfiles.find(profile => profile.id === selectedProfileId) || null;
                    const syncAutoToggle = () => {
                        const activeProfile = getActiveDayNightProfile();
                        autoToggle.checked = Boolean(activeProfile);
                        autoToggle.disabled = dayNightProfiles.length === 0 || isCreatingProfile;
                        autoToggle.closest('.day-night-auto-toggle').classList.toggle('is-enabled', autoToggle.checked);
                        autoToggle.closest('.day-night-auto-toggle').classList.toggle('is-disabled', autoToggle.disabled);
                    };
                    const refreshProfileOptions = () => {
                        profileSelect.replaceChildren();
                        if (dayNightProfiles.length === 0) {
                            profileSelect.add(new Option('暂无 Profile，请先新建', ''));
                        } else {
                            dayNightProfiles.forEach(profile => profileSelect.add(new Option(profile.name, profile.id)));
                        }
                        if (!dayNightProfiles.some(profile => profile.id === selectedProfileId)) {
                            selectedProfileId = dayNightProfiles[0]?.id || '';
                        }
                        profileSelect.value = selectedProfileId;
                        profileSelect.disabled = dayNightProfiles.length === 0 || isCreatingProfile;
                    };
                    const loadProfileEditor = () => {
                        const profile = getSelectedProfile();
                        const defaultTheme = originalSelect.value || themeOptions[0]?.value || '';
                        const editable = Boolean(profile || isCreatingProfile);

                        nameInput.disabled = !editable;
                        nameInput.readOnly = Boolean(profile) && !isCreatingProfile;
                        daySelect.disabled = !editable;
                        nightSelect.disabled = !editable;
                        saveProfileButton.disabled = !editable;
                        renameProfileButton.disabled = !profile;
                        deleteProfileButton.disabled = !profile;

                        if (isCreatingProfile) {
                            nameInput.value = '';
                            populateThemeSelect(daySelect, defaultTheme);
                            populateThemeSelect(nightSelect, defaultTheme);
                        } else if (profile) {
                            nameInput.value = profile.name;
                            populateThemeSelect(daySelect, profile.dayTheme);
                            populateThemeSelect(nightSelect, profile.nightTheme);
                        } else {
                            nameInput.value = '';
                            populateThemeSelect(daySelect, defaultTheme);
                            populateThemeSelect(nightSelect, defaultTheme);
                        }
                        refreshProfileOptions();
                        syncAutoToggle();
                    };
                    const saveSelectedProfile = async () => {
                        const name = nameInput.value.trim();
                        if (!name || !daySelect.value || !nightSelect.value) {
                            toastr.warning('请填写 Profile 名称，并选择日间和夜间主题。');
                            return false;
                        }

                        let profile = getSelectedProfile();
                        if (isCreatingProfile) {
                            profile = {
                                id: `day-night-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
                                name,
                                dayTheme: daySelect.value,
                                nightTheme: nightSelect.value,
                            };
                            dayNightProfiles.push(profile);
                            selectedProfileId = profile.id;
                            isCreatingProfile = false;
                        } else if (profile) {
                            profile.dayTheme = daySelect.value;
                            profile.nightTheme = nightSelect.value;
                        } else {
                            return false;
                        }

                        if (autoToggle.checked) activeDayNightProfileId = profile.id;
                        saveDayNightProfiles();
                        if (autoToggle.checked) await applyActiveDayNightProfile({ manualTrigger: true });
                        loadProfileEditor();
                        toastr.success(`已保存日夜 Profile「${profile.name}」。`);
                        return true;
                    };

                    loadProfileEditor();
                    profileSelect.addEventListener('change', async () => {
                        selectedProfileId = profileSelect.value;
                        isCreatingProfile = false;
                        if (autoToggle.checked && selectedProfileId) {
                            activeDayNightProfileId = selectedProfileId;
                            saveDayNightProfiles();
                            await applyActiveDayNightProfile({ manualTrigger: true });
                        }
                        loadProfileEditor();
                    });
                    newProfileButton.addEventListener('click', event => {
                        event.preventDefault();
                        const name = prompt('请输入新日夜 Profile 的名称：', `日夜 Profile ${dayNightProfiles.length + 1}`)?.trim();
                        if (!name) return;

                        const defaultTheme = originalSelect.value || themeOptions[0]?.value || '';
                        if (!defaultTheme) {
                            toastr.warning('当前没有可用主题，无法新建日夜 Profile。');
                            return;
                        }

                        const profile = {
                            id: `day-night-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
                            name,
                            dayTheme: defaultTheme,
                            nightTheme: defaultTheme,
                        };
                        dayNightProfiles.push(profile);
                        selectedProfileId = profile.id;
                        isCreatingProfile = false;
                        saveDayNightProfiles();
                        loadProfileEditor();
                        toastr.success(`已新建日夜 Profile「${profile.name}」，请设置日间与夜间主题后保存更改。`);
                    });
                    saveProfileButton.addEventListener('click', event => {
                        event.preventDefault();
                        saveSelectedProfile();
                    });
                    renameProfileButton.addEventListener('click', event => {
                        event.preventDefault();
                        const profile = getSelectedProfile();
                        if (!profile) return;
                        const name = prompt('请输入新的 Profile 名称：', profile.name)?.trim();
                        if (!name || name === profile.name) return;
                        profile.name = name;
                        saveDayNightProfiles();
                        loadProfileEditor();
                        toastr.success(`已重命名为「${name}」。`);
                    });
                    deleteProfileButton.addEventListener('click', event => {
                        event.preventDefault();
                        const profile = getSelectedProfile();
                        if (!profile || !confirm(`确定要删除日夜 Profile「${profile.name}」吗？`)) return;
                        dayNightProfiles = dayNightProfiles.filter(item => item.id !== profile.id);
                        if (activeDayNightProfileId === profile.id) activeDayNightProfileId = '';
                        selectedProfileId = dayNightProfiles[0]?.id || '';
                        saveDayNightProfiles();
                        loadProfileEditor();
                        toastr.success('已删除日夜 Profile。');
                    });
                    autoToggle.addEventListener('change', async () => {
                        if (autoToggle.checked) {
                            const profile = getSelectedProfile();
                            if (!profile) {
                                autoToggle.checked = false;
                                toastr.warning('请先新建并保存一个日夜 Profile。');
                            } else {
                                activeDayNightProfileId = profile.id;
                                saveDayNightProfiles();
                                await applyActiveDayNightProfile({ manualTrigger: true });
                                toastr.success(`已开启自动日夜切换：「${profile.name}」（平时手动换主题不会被强行切回）。`);
                            }
                        } else {
                            activeDayNightProfileId = '';
                            saveDayNightProfiles();
                            toastr.info('已关闭自动日夜切换。');
                        }
                        loadProfileEditor();
                    });

                    await callGenericPopup(popupContent, POPUP_TYPE.CONFIRM, '', {
                        okButton: '完成',
                        cancelButton: '关闭',
                        wide: true,
                    });
                }

                const onSystemThemeChanged = () => {
                    updateDayNightProfileButton();
                    const nowMode = isSystemDarkMode() ? 'dark' : 'light';
                    if (nowMode === lastObservedSystemMode) {
                        // 系统仍处于同一日间或夜间时段（仅切后台回前台、锁屏解锁、关弹窗或刷新网页），绝不强行覆盖用户手动选择的主题！
                        return;
                    }
                    lastObservedSystemMode = nowMode;
                    try { localStorage.setItem(LAST_DAY_NIGHT_MODE_KEY, nowMode); } catch (_e) { /* ignore */ }
                    applyActiveDayNightProfile({ manualTrigger: false });
                };
                if (systemThemeMediaQuery?.addEventListener) {
                    systemThemeMediaQuery.addEventListener('change', onSystemThemeChanged);
                } else if (systemThemeMediaQuery?.addListener) {
                    systemThemeMediaQuery.addListener(onSystemThemeChanged);
                }
                // 移动端浏览器从后台恢复时重新读取一次系统日夜状态；仅在系统真正发生日<->夜跨越时才触发切换。
                const resyncSystemThemeOnForeground = () => {
                    if (!document.hidden) onSystemThemeChanged();
                };
                document.addEventListener('visibilitychange', resyncSystemThemeOnForeground);
                window.addEventListener('focus', resyncSystemThemeOnForeground);
                window.addEventListener('pageshow', resyncSystemThemeOnForeground);

                /**
                 * 将“删除已选”接入酒馆原生背景页。
                 * 原生背景页已负责多选状态和分类；这里仅复用被标记为 selected 的背景文件执行删除。
                 */
                function installNativeBackgroundBulkDelete() {
                    const selectionModeButton = document.querySelector('#bg_selection_mode_button');
                    const addToFolderButton = document.querySelector('#bg_group_add_to_folder_button');
                    const backgroundList = document.querySelector('#bg_menu_content');
                    if (!selectionModeButton || !addToFolderButton || !backgroundList) return;

                    document.querySelector('#theme-manager-delete-selected-backgrounds')?.remove();

                    const deleteButton = document.createElement('button');
                    deleteButton.id = 'theme-manager-delete-selected-backgrounds';
                    deleteButton.type = 'button';
                    deleteButton.className = 'menu_button menu_button_icon';
                    deleteButton.title = '删除已选背景';
                    deleteButton.innerHTML = '<i class="fa-solid fa-trash"></i><span>删除已选</span>';
                    deleteButton.style.display = 'none';
                    selectionModeButton.parentElement?.insertBefore(deleteButton, selectionModeButton);

                    const getSelectedFiles = () => Array.from(
                        backgroundList.querySelectorAll('.bg_example.folder-group-selected[bgfile]'),
                    ).map(element => element.getAttribute('bgfile')).filter(Boolean);

                    const syncDeleteButton = () => {
                        const isSelectionMode = selectionModeButton.classList.contains('active');
                        if (!isSelectionMode) {
                            deleteButton.style.display = 'none';
                            deleteButton.disabled = true;
                            return;
                        }
                        const selectedFiles = getSelectedFiles();
                        deleteButton.style.display = selectedFiles.length > 0 ? '' : 'none';
                        deleteButton.disabled = selectedFiles.length === 0;
                        deleteButton.title = selectedFiles.length > 0
                            ? `删除已选的 ${selectedFiles.length} 个背景`
                            : '删除已选背景';
                    };

                    let syncRafPending = false;
                    const scheduleSync = () => {
                        if (syncRafPending) return;
                        syncRafPending = true;
                        requestAnimationFrame(() => {
                            syncRafPending = false;
                            syncDeleteButton();
                        });
                    };
                    selectionModeButton.addEventListener('click', scheduleSync);
                    document.querySelector('#bg_tabs')?.addEventListener('tabsactivate', scheduleSync);
                    backgroundList.addEventListener('click', scheduleSync);
                    new MutationObserver(scheduleSync).observe(backgroundList, {
                        subtree: true,
                        childList: true,
                        attributes: true,
                        attributeFilter: ['class'],
                    });

                    deleteButton.addEventListener('click', async () => {
                        const selectedFiles = getSelectedFiles();
                        if (selectedFiles.length === 0) {
                            toastr.info('请先在原生背景页选中至少一个背景图。');
                            syncDeleteButton();
                            return;
                        }
                        if (!confirm(`确定要永久删除选中的 ${selectedFiles.length} 个背景图吗？此操作不可撤销。`)) return;

                        deleteButton.disabled = true;
                        showLoader();
                        let successCount = 0;
                        let errorCount = 0;
                        try {
                            for (const bgFile of selectedFiles) {
                                try {
                                    await deleteBackground(bgFile);
                                    successCount++;
                                } catch (error) {
                                    console.error(`删除背景 "${bgFile}" 时出错:`, error);
                                    errorCount++;
                                }
                            }
                            await refreshNativeBackgrounds();
                        } finally {
                            hideLoader();
                            scheduleSync();
                        }

                        const message = `背景删除完成：成功 ${successCount} 个，失败 ${errorCount} 个。`;
                        if (errorCount === 0) {
                            toastr.success(message);
                        } else if (successCount === 0) {
                            toastr.error(message);
                        } else {
                            toastr.warning(message);
                        }
                    });

                    syncDeleteButton();
                }

                installNativeBackgroundBulkDelete();

                function saveCategoryOrder() {
                    const newOrder = Array.from(contentWrapper.querySelectorAll('.theme-category'))
                        .map(div => div.dataset.categoryName)
                        .filter(name => name && name !== '⭐ 收藏夹' && name !== '未分类');
                    saveJSON(CATEGORY_ORDER_KEY, newOrder);
                    toastr.info('文件夹顺序已保存。');
                }

                function setCollapsed(isCollapsed, animate = false) {
                    if (isCollapsed) {
                        if (animate) {
                            content.style.maxHeight = content.scrollHeight + 'px';
                            requestAnimationFrame(() => {
                                content.style.maxHeight = '0px';
                                content.style.paddingTop = '0px';
                                content.style.paddingBottom = '0px';
                                content.style.fontSize = '0';
                            });
                        } else {
                            content.style.maxHeight = '0px';
                            content.style.paddingTop = '0px';
                            content.style.paddingBottom = '0px';
                            content.style.fontSize = '0';
                        }
                        toggleIcon.classList.add('collapsed');
                        saveCollapseFlag(true);
                    } else {
                        content.style.paddingTop = '';
                        content.style.paddingBottom = '';
                        content.style.fontSize = '';
                        if (animate) {
                            content.style.maxHeight = content.scrollHeight + 'px';
                            setTimeout(() => { content.style.maxHeight = ''; }, 300);
                        } else {
                            content.style.maxHeight = '';
                        }
                        toggleIcon.classList.remove('collapsed');
                        saveCollapseFlag(false);
                    }
                }

                function updateGroupModeBarUI() {
                    const isColorMode = themeGroupMode === 'color';
                    if (groupModeBar) {
                        groupModeBar.querySelectorAll('.tm-group-tab').forEach(btn => {
                            btn.classList.toggle('selected', btn.dataset.groupMode === themeGroupMode);
                        });
                    }
                    if (colorGranularityBox) {
                        colorGranularityBox.style.display = isColorMode ? 'inline-flex' : 'none';
                        colorGranularityBox.querySelectorAll('.tm-gran-btn').forEach(btn => {
                            btn.classList.toggle('selected', Number(btn.dataset.colorGran) === colorGranularity);
                        });
                    }
                }

                async function ensureAllThemeColorsClassified({ force = false } = {}) {
                    const runId = ++colorScanRunId;
                    const themesList = allParsedThemes.length > 0
                        ? allParsedThemes.map(t => t.value)
                        : Array.from(originalSelect.options).map(o => o.value).filter(Boolean);
                    if (themesList.length === 0) return;

                    // 先确保旧主题的 180B 配色摘要已就绪（只跑一次，零内存驻留）
                    const missingSummary = themesList.some(name => !Object.prototype.hasOwnProperty.call(persistedPaletteSummaries, name));
                    if (missingSummary && !isSyncingOfflinePalettes) {
                        hasAttemptedAutoPaletteSync = true;
                        await syncAllOfflineThemePalettesOnce({ silent: true });
                    }
                    if (runId !== colorScanRunId) return;

                    const pending = themesList.filter(name => {
                        if (force) return true;
                        const c = themeColorCache[name];
                        return !c || c.sig !== buildThemeColorSignature(name) || !VALID_COLOR_12_SET.has(c.c12);
                    });
                    if (pending.length === 0) {
                        if (colorScanStatusEl) colorScanStatusEl.hidden = true;
                        return;
                    }

                    isScanningThemeColors = true;
                    const total = pending.length;
                    const CHUNK_SIZE = 10;
                    try {
                        for (let i = 0; i < total; i += CHUNK_SIZE) {
                            if (runId !== colorScanRunId) return;
                            const slice = pending.slice(i, i + CHUNK_SIZE);
                            if (colorScanStatusEl) {
                                colorScanStatusEl.hidden = false;
                                colorScanStatusEl.textContent = `识色 ${Math.min(total, i + slice.length)}/${total}`;
                            }
                            await Promise.all(slice.map(name => classifySingleThemeColor(name, { force })));
                            await new Promise(r => setTimeout(r, 12));
                        }
                        try {
                            localStorage.setItem(THEME_COLOR_CACHE_KEY, JSON.stringify(themeColorCache));
                        } catch (_fe) { /* ignore quota */ }
                        if (runId === colorScanRunId && themeGroupMode === 'color' && hasInitializedThemeList) {
                            await buildThemeUI();
                        }
                    } finally {
                        if (runId === colorScanRunId) {
                            isScanningThemeColors = false;
                            if (colorScanStatusEl) colorScanStatusEl.hidden = true;
                        }
                    }
                }

                function startBackgroundBindingForTheme(targetThemeName) {
                    if (!targetThemeName) return;
                    isBindingMode = true;
                    themeNameToBind = targetThemeName;
                    const toggleButton = document.querySelector('#backgrounds-drawer-toggle') || document.querySelector('#logo_block .drawer-toggle');
                    if (toggleButton) {
                        toggleButton.click();
                    }
                    toastr.info('请在背景面板中点选一张图片完成绑定。', '进入背景绑定模式');
                }

                async function unbindBackgroundForTheme(targetThemeName) {
                    if (!targetThemeName || !themeBackgroundBindings[targetThemeName]) return;
                    delete themeBackgroundBindings[targetThemeName];
                    saveJSON(THEME_BACKGROUND_BINDINGS_KEY, themeBackgroundBindings);
                    resolvedThemePaletteCache.clear();
                    await classifySingleThemeColor(targetThemeName, { force: true });
                    const display = targetThemeName.replace(/\[.*?\]/g, '').trim() || targetThemeName;
                    toastr.success(`主题「${display}」已解除背景图绑定。`);
                    await buildThemeUI();
                }

                async function openBoundBgActionDialog(targetThemeName) {
                    const boundBg = themeBackgroundBindings[targetThemeName];
                    if (!boundBg) {
                        startBackgroundBindingForTheme(targetThemeName);
                        return;
                    }
                    const display = targetThemeName.replace(/\[.*?\]/g, '').trim() || targetThemeName;
                    const box = document.createElement('div');
                    box.className = 'tm-preview-settings-dialog';
                    box.innerHTML = `
                        <h4>🔗 背景图绑定 · ${escapeHtml(display)}</h4>
                        <div class="tm-preview-stats-box">当前已绑定背景图：<b>${escapeHtml(boundBg)}</b></div>
                        <div class="tm-preview-btn-row">
                            <button type="button" class="menu_button" id="tm-change-bound-bg-btn">🖼️ 更换绑定背景</button>
                            <button type="button" class="menu_button day-night-delete-profile" id="tm-remove-bound-bg-btn">🚫 解除当前绑定</button>
                        </div>
                    `;
                    let chosenAction = '';
                    box.querySelector('#tm-change-bound-bg-btn').addEventListener('click', () => {
                        chosenAction = 'change';
                        document.querySelector('.popup-button-ok, .popup-button-close')?.click();
                    });
                    box.querySelector('#tm-remove-bound-bg-btn').addEventListener('click', () => {
                        chosenAction = 'unbind';
                        document.querySelector('.popup-button-ok, .popup-button-close')?.click();
                    });
                    await callGenericPopup(box, POPUP_TYPE.DISPLAY, null, { okButton: '关闭' });
                    if (chosenAction === 'change') {
                        startBackgroundBindingForTheme(targetThemeName);
                    } else if (chosenAction === 'unbind') {
                        await unbindBackgroundForTheme(targetThemeName);
                    }
                }

                // ===================== 三改新增：移动端防误触切主题护盾 + 单主题/批量可视化「移动到分类文件夹」 =====================
                let suppressThemeSwitchUntil = 0;
                let lastPanelScrollAt = 0;
                const activeTouchGesture = {
                    active: false,
                    startX: 0,
                    startY: 0,
                    moved: false,
                    startThemeItem: null,
                };
                let lastEndedTouch = {
                    moved: false,
                    startThemeItem: null,
                    endedAt: 0,
                };

                function armUiActionCooldown(durationMs = 380) {
                    const until = Date.now() + durationMs;
                    if (until > suppressThemeSwitchUntil) {
                        suppressThemeSwitchUntil = until;
                    }
                }

                function shouldBlockThemeSwitchOnClick(themeItem, rawTarget) {
                    const now = Date.now();
                    if (now < suppressThemeSwitchUntil) return true;
                    if (now - lastPanelScrollAt < 250) return true;
                    // 任何按钮或按钮容器区（含按钮之间的 5px 缝隙）绝不允许穿透触发主题切换！
                    if (!rawTarget || rawTarget.closest('button, input, select, a, label, .theme-item-buttons, .theme-gallery-quick-actions, .theme-category-title')) {
                        return true;
                    }
                    // 列表模式下：仅允许明确点击「主题文字标题 (.theme-item-name)」时才切换主题，点右侧留白或第二行空白绝不误切！
                    const isGalleryCard = themeItem.classList.contains('theme-gallery-card');
                    if (!isGalleryCard && !rawTarget.closest('.theme-item-name')) {
                        return true;
                    }
                    // 触摸屏防滑动/防布局跳变误判：若刚才手指滑动过 (>7px)，或按下与抬起不是同一个主题行（如展开文件夹导致列表顶上来），一律拦截！
                    if (activeTouchGesture.moved) return true;
                    if (now - lastEndedTouch.endedAt < 650) {
                        if (lastEndedTouch.moved) return true;
                        if (lastEndedTouch.startThemeItem && lastEndedTouch.startThemeItem !== themeItem) return true;
                    }
                    return false;
                }

                function installAntiMisclickGuards() {
                    const onAnyScroll = () => {
                        lastPanelScrollAt = Date.now();
                        armUiActionCooldown(260);
                    };
                    if (typeof window.addEventListener === 'function') {
                        window.addEventListener('scroll', onAnyScroll, { capture: true, passive: true });
                    }
                    if (typeof document.addEventListener === 'function') {
                        document.addEventListener('scroll', onAnyScroll, { capture: true, passive: true });
                    }
                    const settingsDrawerEl = document.getElementById('user-settings-block');
                    settingsDrawerEl?.addEventListener('scroll', onAnyScroll, { capture: true, passive: true });
                    contentWrapper?.addEventListener('scroll', onAnyScroll, { capture: true, passive: true });

                    managerPanel.addEventListener('touchstart', (e) => {
                        const t = e.touches && e.touches[0];
                        if (!t) return;
                        activeTouchGesture.active = true;
                        activeTouchGesture.startX = t.clientX;
                        activeTouchGesture.startY = t.clientY;
                        activeTouchGesture.moved = false;
                        activeTouchGesture.startThemeItem = e.target?.closest?.('.theme-item') || null;
                    }, { passive: true });

                    managerPanel.addEventListener('touchmove', (e) => {
                        if (!activeTouchGesture.active) return;
                        const t = e.touches && e.touches[0];
                        if (!t) return;
                        const dist = Math.hypot(t.clientX - activeTouchGesture.startX, t.clientY - activeTouchGesture.startY);
                        if (dist > 7) {
                            activeTouchGesture.moved = true;
                            armUiActionCooldown(340);
                        }
                    }, { passive: true });

                    const finishTouch = () => {
                        if (!activeTouchGesture.active && !activeTouchGesture.moved) return;
                        lastEndedTouch = {
                            moved: activeTouchGesture.moved,
                            startThemeItem: activeTouchGesture.startThemeItem,
                            endedAt: Date.now(),
                        };
                        if (activeTouchGesture.moved) {
                            armUiActionCooldown(340);
                        }
                        activeTouchGesture.active = false;
                        activeTouchGesture.moved = false;
                    };
                    managerPanel.addEventListener('touchend', finishTouch, { passive: true });
                    managerPanel.addEventListener('touchcancel', finishTouch, { passive: true });

                    // 点击上方功能栏/状态栏/分组切换栏任意按钮时，开启 380ms 保护期，防止界面高度变化后幽灵点击落到下方主题行！
                    for (const barEl of [
                        managerPanel.querySelector('#tm-current-theme-bar'),
                        managerPanel.querySelector('.theme-manager-actions'),
                        groupModeBar,
                        batchActionsBar,
                    ]) {
                        barEl?.addEventListener('click', () => armUiActionCooldown(380), true);
                    }
                }
                installAntiMisclickGuards();

                // ===================== 三改新增 A：原生酒馆无刷新即时生效引擎（解决批量导入与移动改名后不刷新点不动的问题） =====================
                const sessionLiveThemes = new Map(); // 当前会话内新导入/刚改名的完整主题对象（LRU 上限 64，零开机内存）
                const SESSION_LIVE_MAX = 64;
                let powerUserModulePromise = null;

                function getPowerUserModule() {
                    if (powerUserModulePromise) return powerUserModulePromise;
                    if (typeof window !== 'undefined' && /^https?:$/i.test(window.location?.protocol || '')) {
                        // 使用 new Function 包装动态 import，兼容所有非 module 脚本上下文且在 Node VM 测试中安全降级
                        try {
                            const dynImport = new Function('p', 'return import(p)');
                            powerUserModulePromise = dynImport('/scripts/power-user.js').catch(() => null);
                            return powerUserModulePromise;
                        } catch (_ie) { /* fallback */ }
                    }
                    powerUserModulePromise = Promise.resolve(null);
                    return powerUserModulePromise;
                }

                function rememberSessionLiveTheme(themeName, themeObj) {
                    if (!themeName || !themeObj || typeof themeObj !== 'object') return;
                    if (sessionLiveThemes.has(themeName)) {
                        sessionLiveThemes.delete(themeName);
                    } else if (sessionLiveThemes.size >= SESSION_LIVE_MAX) {
                        const oldestKey = sessionLiveThemes.keys().next().value;
                        if (oldestKey) sessionLiveThemes.delete(oldestKey);
                    }
                    sessionLiveThemes.set(themeName, { ...themeObj, name: themeName });

                    // 若 /scripts/power-user.js 暴露了 themes 数组，同步写入其内存字典
                    getPowerUserModule().then(mod => {
                        if (mod && Array.isArray(mod.themes)) {
                            const idx = mod.themes.findIndex(x => x && x.name === themeName);
                            if (idx >= 0) mod.themes[idx] = { ...themeObj, name: themeName };
                            else mod.themes.push({ ...themeObj, name: themeName });
                        }
                    }).catch(() => {});
                }

                function renameSessionLiveThemeKey(oldName, newName) {
                    if (!oldName || !newName || oldName === newName) return;
                    if (sessionLiveThemes.has(oldName)) {
                        const prevObj = sessionLiveThemes.get(oldName);
                        sessionLiveThemes.delete(oldName);
                        rememberSessionLiveTheme(newName, { ...prevObj, name: newName });
                    }
                    if (ephemeralServerThemesMap.has(oldName)) {
                        const prevServerObj = ephemeralServerThemesMap.get(oldName);
                        ephemeralServerThemesMap.delete(oldName);
                        ephemeralServerThemesMap.set(newName, { ...prevServerObj, name: newName });
                    }
                    getPowerUserModule().then(mod => {
                        if (mod && Array.isArray(mod.themes)) {
                            const idx = mod.themes.findIndex(x => x && x.name === oldName);
                            if (idx >= 0) mod.themes[idx].name = newName;
                        }
                    }).catch(() => {});
                }

                const ST_NATIVE_THEME_FIELD_KEYS = [
                    'main_text_color', 'italics_text_color', 'underline_text_color', 'quote_text_color',
                    'blur_tint_color', 'chat_tint_color', 'user_mes_blur_tint_color', 'bot_mes_blur_tint_color',
                    'shadow_color', 'shadow_width', 'border_color', 'font_scale', 'fast_ui_mode', 'waifuMode',
                    'avatar_style', 'chat_display', 'toastr_position', 'noShadows', 'chat_width', 'custom_css',
                    'compact_input_area', 'blur_strength', 'expand_message_actions', 'bogus_folders',
                    'zoomed_avatar_magnification', 'reduced_motion', 'click_to_edit',
                ];

                async function applySessionLiveThemeToTavern(themeName) {
                    const themeObj = sessionLiveThemes.get(themeName);
                    if (!themeObj) return false;
                    if (typeof window.baibaokuHydrateTheme === 'function') {
                        window.baibaokuHydrateTheme(themeObj);
                        return true;
                    }

                    // 1. 将主题 JSON 中的全部属性完整写入酒馆全局 powerUserSettings
                    if (powerUserSettings && typeof powerUserSettings === 'object') {
                        powerUserSettings.theme = themeName;
                        for (const key of ST_NATIVE_THEME_FIELD_KEYS) {
                            if (Object.prototype.hasOwnProperty.call(themeObj, key)) {
                                powerUserSettings[key] = themeObj[key];
                            }
                        }
                        for (const [k, v] of Object.entries(themeObj)) {
                            if (k === 'name') continue;
                            if (Object.prototype.hasOwnProperty.call(powerUserSettings, k)) {
                                powerUserSettings[k] = v;
                            }
                        }
                        // 确保新主题若无 custom_css 时清空旧主题残留 CSS
                        powerUserSettings.custom_css = typeof themeObj.custom_css === 'string' ? themeObj.custom_css : '';
                    }

                    // 2. 立即把 custom_css 注入酒馆原生 <style id="custom-style"> 与 #customCSS 文本框
                    const cssText = typeof themeObj.custom_css === 'string' ? themeObj.custom_css : '';
                    let customStyleEl = document.getElementById('custom-style');
                    if (!customStyleEl && document.head) {
                        customStyleEl = document.createElement('style');
                        customStyleEl.id = 'custom-style';
                        document.head.appendChild(customStyleEl);
                    }
                    if (customStyleEl) {
                        customStyleEl.textContent = cssText;
                        customStyleEl.innerHTML = cssText;
                    }
                    const customCssBox = document.getElementById('customCSS');
                    if (customCssBox && 'value' in customCssBox) {
                        customCssBox.value = cssText;
                    }

                    // 3. 同步写入 :root 原生 --SmartTheme* CSS 变量与 body 模式类名（即使未导出内部函数也 100% 即刻生效）
                    const rootStyle = document.documentElement?.style;
                    if (rootStyle) {
                        const varMap = [
                            ['--SmartThemeBodyColor', themeObj.main_text_color],
                            ['--SmartThemeEmColor', themeObj.italics_text_color],
                            ['--SmartThemeUnderlineColor', themeObj.underline_text_color],
                            ['--SmartThemeQuoteColor', themeObj.quote_text_color],
                            ['--SmartThemeBlurTintColor', themeObj.blur_tint_color],
                            ['--SmartThemeChatTintColor', themeObj.chat_tint_color],
                            ['--SmartThemeUserMesBlurTintColor', themeObj.user_mes_blur_tint_color],
                            ['--SmartThemeBotMesBlurTintColor', themeObj.bot_mes_blur_tint_color],
                            ['--SmartThemeShadowColor', themeObj.shadow_color],
                            ['--SmartThemeBorderColor', themeObj.border_color],
                        ];
                        for (const [cssVar, val] of varMap) {
                            if (typeof val === 'string' && val.trim()) {
                                rootStyle.setProperty(cssVar, val.trim());
                            }
                        }
                        if (themeObj.shadow_width !== undefined) {
                            rootStyle.setProperty('--SmartThemeShadowWidth', `${themeObj.shadow_width}px`);
                        }
                        if (themeObj.font_scale !== undefined) {
                            rootStyle.setProperty('--fontScale', String(themeObj.font_scale));
                        }
                        if (themeObj.blur_strength !== undefined) {
                            rootStyle.setProperty('--blurStrength', `${themeObj.blur_strength}px`);
                            rootStyle.setProperty('--SmartThemeBlurStrength', `${themeObj.blur_strength}px`);
                        }
                        if (themeObj.chat_width !== undefined) {
                            rootStyle.setProperty('--sheldWidth', `${themeObj.chat_width}vw`);
                        }
                    }
                    if (document.body?.classList) {
                        if (typeof themeObj.fast_ui_mode === 'boolean') document.body.classList.toggle('no-blur', themeObj.fast_ui_mode);
                        if (typeof themeObj.waifuMode === 'boolean') document.body.classList.toggle('waifuMode', themeObj.waifuMode);
                        if (typeof themeObj.noShadows === 'boolean') document.body.classList.toggle('noShadows', themeObj.noShadows);
                    }

                    // 4. 调用酒馆原生 power-user.js 导出的刷新器同步所有设置控件与滑块，并落盘保存
                    try {
                        const mod = await getPowerUserModule();
                        if (mod) {
                            if (typeof mod.applyThemeColor === 'function') mod.applyThemeColor();
                            if (typeof mod.applyCustomCSS === 'function') mod.applyCustomCSS();
                            if (typeof mod.applyPowerUserSettings === 'function') mod.applyPowerUserSettings();
                        }
                    } catch (_me) { /* ignore */ }

                    saveSettingsDebounced();
                    return true;
                }

                // ===================== 三改新增 B：0.03秒乐观瞬移 + 后台静默队列同步（35秒空闲自动释放临时缓存，连续移动 0 等待！） =====================
                const ephemeralServerThemesMap = new Map();
                let ephemeralFetchPromise = null;
                let ephemeralClearTimer = null;
                let bgServerRenameChain = Promise.resolve();
                let pendingServerSyncJobs = 0;

                function scheduleClearEphemeralServerThemes() {
                    if (ephemeralClearTimer) clearTimeout(ephemeralClearTimer);
                    ephemeralClearTimer = setTimeout(() => {
                        ephemeralClearTimer = null;
                        if (pendingServerSyncJobs === 0) {
                            ephemeralServerThemesMap.clear();
                        }
                    }, 35000);
                }

                async function ensureEphemeralServerThemesLoaded() {
                    if (ephemeralServerThemesMap.size > 0) {
                        scheduleClearEphemeralServerThemes();
                        return ephemeralServerThemesMap;
                    }
                    if (!ephemeralFetchPromise) {
                        ephemeralFetchPromise = (async () => {
                            const arr = await getAllThemesFromAPI();
                            for (let i = 0; i < arr.length; i++) {
                                const t = arr[i];
                                if (t && t.name) {
                                    ephemeralServerThemesMap.set(t.name, t);
                                }
                                arr[i] = null;
                            }
                            arr.length = 0;
                            scheduleClearEphemeralServerThemes();
                            return ephemeralServerThemesMap;
                        })().finally(() => {
                            ephemeralFetchPromise = null;
                        });
                    }
                    return ephemeralFetchPromise;
                }

                if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
                    window.addEventListener('beforeunload', (e) => {
                        if (pendingServerSyncJobs > 0) {
                            e.preventDefault();
                            e.returnValue = '';
                        }
                    });
                }

                function enqueueBackgroundServerRenames(renamePairs) {
                    if (!Array.isArray(renamePairs) || renamePairs.length === 0) return Promise.resolve();
                    pendingServerSyncJobs += renamePairs.length;
                    bgServerRenameChain = bgServerRenameChain.then(async () => {
                        const useBaibaoku = typeof window.baibaokuHydrateTheme === 'function';
                        for (const { oldName, newName } of renamePairs) {
                            try {
                                let themeObj = sessionLiveThemes.get(newName)
                                    || sessionLiveThemes.get(oldName)
                                    || ephemeralServerThemesMap.get(newName)
                                    || ephemeralServerThemesMap.get(oldName)
                                    || null;

                                if (!themeObj) {
                                    if (useBaibaoku) {
                                        themeObj = await fetchFullThemeFromServer(oldName);
                                    } else {
                                        const map = await ensureEphemeralServerThemesLoaded();
                                        themeObj = map.get(oldName) || map.get(newName) || null;
                                    }
                                }
                                if (themeObj) {
                                    themeObj = await resolveFullTheme(themeObj);
                                }
                                if (!themeObj || themeObj.__baibaokuLazyTheme === true) {
                                    console.warn(`[Theme Manager] 后台移动未取到主题「${oldName}」完整对象，已跳过写盘。`);
                                    continue;
                                }
                                const newThemeObject = { ...themeObj, name: newName };
                                ephemeralServerThemesMap.delete(oldName);
                                ephemeralServerThemesMap.set(newName, newThemeObject);
                                rememberSessionLiveTheme(newName, newThemeObject);
                                syncNativeThemeCache(oldName, newThemeObject);
                                await saveTheme(newThemeObject);
                                await deleteTheme(oldName);
                            } catch (err) {
                                console.error(`[Theme Manager] 后台保存移动主题「${oldName} -> ${newName}」失败:`, err);
                                toastr.error(`后台同步主题「${newName}」失败：${err.message}`);
                            } finally {
                                pendingServerSyncJobs = Math.max(0, pendingServerSyncJobs - 1);
                                scheduleClearEphemeralServerThemes();
                            }
                        }
                    });
                    return bgServerRenameChain;
                }

                async function moveThemesToTargetCategory(themeNames, targetFolderRaw) {
                    const list = Array.isArray(themeNames) ? themeNames.filter(Boolean) : [];
                    if (list.length === 0) return false;

                    const isUncategorizedTarget = targetFolderRaw === '__uncategorized__';
                    const cleanFolder = isUncategorizedTarget ? '' : sanitizeTagText(targetFolderRaw);
                    if (!isUncategorizedTarget && !cleanFolder) {
                        toastr.warning('分类文件夹名称为空或包含非法字符。');
                        return false;
                    }

                    armUiActionCooldown(450);
                    const activeNamesSet = new Set(Array.from(originalSelect.options).map(o => o.value).filter(Boolean));
                    const renamePairs = [];
                    let skippedCount = 0;

                    for (const oldName of list) {
                        const baseName = stripThemeTagsBase(oldName) || oldName;
                        const newName = isUncategorizedTarget
                            ? baseName
                            : `[${cleanFolder}] ${baseName}`.replace(/\s{2,}/g, ' ').trim();
                        if (!newName || newName === oldName) {
                            skippedCount++;
                            continue;
                        }
                        if (activeNamesSet.has(newName)) {
                            toastr.warning(`已存在同名主题「${newName}」，已跳过以防覆盖。`);
                            skippedCount++;
                            continue;
                        }
                        activeNamesSet.delete(oldName);
                        activeNamesSet.add(newName);
                        renamePairs.push({ oldName, newName });
                    }

                    if (renamePairs.length === 0) {
                        if (skippedCount > 0) {
                            toastr.info('该主题已在目标分类中，无需重复移动。');
                        }
                        return false;
                    }

                    // 阶段 1：前端乐观瞬移（<50ms 立即更新下拉框、全部绑定关系与列表界面，无需干等 5 秒 API 全量读取！）
                    for (const { oldName, newName } of renamePairs) {
                        markRecentlyDeleted(recentlyDeletedThemes, oldName);
                        manualUpdateOriginalSelect('rename', oldName, newName);
                        renameSessionLiveThemeKey(oldName, newName);
                        reapplyIfActiveThemeChanged(oldName, newName);
                        await migrateThemeIdentity(oldName, newName);
                    }
                    knownSelectThemeNames = new Set(Array.from(originalSelect.options).map(o => o.value).filter(Boolean));
                    await buildThemeUI();

                    const destLabel = isUncategorizedTarget ? '未分类' : cleanFolder;
                    toastr.success(renamePairs.length === 1
                        ? `⚡ 已移至「${destLabel}」`
                        : `⚡ 已将 ${renamePairs.length} 个主题移至「${destLabel}」`);

                    // 阶段 2：后台静默异步写盘（35秒内连续移多个主题共享同一份临时字典，瞬间落盘且不卡界面！）
                    enqueueBackgroundServerRenames(renamePairs);
                    armUiActionCooldown(380);
                    return true;
                }

                // ===================== 三改新增 C：🔤 聊天消息正文字号固定 + 真实字形墨迹高度补偿（仅管 .mes_text，绝不改输入框与菜单！） =====================
                let glyphMeasureCanvas = null;
                let baselineSansInkHeight = 0;
                const fontCompRatioCache = new Map();
                let lastMeasuredCompensation = { ratio: 1, finalPx: 15.5, fontFamily: '' };

                function measureFontGlyphInkHeight32(fontFamilyCss) {
                    try {
                        if (!glyphMeasureCanvas) {
                            glyphMeasureCanvas = document.createElement('canvas');
                            glyphMeasureCanvas.width = 96;
                            glyphMeasureCanvas.height = 56;
                        }
                        const ctx = glyphMeasureCanvas.getContext('2d', { willReadFrequently: true });
                        if (!ctx) return 0;
                        ctx.font = `normal 400 32px ${fontFamilyCss}`;
                        if (typeof ctx.measureText === 'function') {
                            const m = ctx.measureText('永国郁好xH');
                            if (m && typeof m.actualBoundingBoxAscent === 'number' && typeof m.actualBoundingBoxDescent === 'number') {
                                const h = m.actualBoundingBoxAscent + m.actualBoundingBoxDescent;
                                if (h >= 10 && h <= 46) return h;
                            }
                        }
                        if (typeof ctx.clearRect === 'function' && typeof ctx.fillText === 'function' && typeof ctx.getImageData === 'function') {
                            ctx.clearRect(0, 0, 96, 56);
                            ctx.fillStyle = '#000';
                            ctx.textBaseline = 'alphabetic';
                            ctx.fillText('永国', 6, 40);
                            const data = ctx.getImageData(0, 0, 96, 56)?.data;
                            if (data && data.length >= 96 * 56 * 4) {
                                let minY = 56;
                                let maxY = -1;
                                for (let y = 0; y < 56; y++) {
                                    for (let x = 0; x < 96; x++) {
                                        if (data[(y * 96 + x) * 4 + 3] > 24) {
                                            if (y < minY) minY = y;
                                            if (y > maxY) maxY = y;
                                        }
                                    }
                                }
                                if (maxY >= minY) return (maxY - minY + 1);
                            }
                        }
                    } catch (_ge) { /* ignore */ }
                    return 0;
                }

                function computeActiveChatFontCompensationRatio() {
                    const sampleEl = document.querySelector('#chat .mes .mes_text')
                        || document.getElementById('chat')
                        || document.body;
                    if (!sampleEl) return { ratio: 1, fontFamily: '' };
                    const cs = window.getComputedStyle(sampleEl);
                    const fam = (cs.getPropertyValue('font-family') || cs.fontFamily || '').trim();
                    if (!fam) return { ratio: 1, fontFamily: '' };

                    if (fontCompRatioCache.has(fam)) {
                        return { ratio: fontCompRatioCache.get(fam), fontFamily: fam };
                    }
                    if (!baselineSansInkHeight) {
                        baselineSansInkHeight = measureFontGlyphInkHeight32('sans-serif') || 27.2;
                    }
                    const curInkH = measureFontGlyphInkHeight32(fam);
                    let ratio = 1;
                    if (curInkH >= 10 && baselineSansInkHeight >= 10) {
                        const rawRatio = baselineSansInkHeight / curInkH;
                        // 偏差 <2.5% 视为常规标准黑体/圆体不作改动；偏瘦小花体/手写体自动按真实字面高度放大补偿（上限 +26%）
                        if (Math.abs(rawRatio - 1) >= 0.025) {
                            ratio = Math.min(1.26, Math.max(0.92, rawRatio));
                        }
                    }
                    fontCompRatioCache.set(fam, ratio);
                    return { ratio, fontFamily: fam };
                }

                function syncChatBodyFontLock() {
                    const rootEl = document.documentElement;
                    if (!rootEl || !document.body) return;

                    let styleEl = document.getElementById('tm-chat-font-lock-style');
                    if (!chatFontLockEnabled) {
                        rootEl.removeAttribute('data-tm-chat-font-lock');
                        if (styleEl) styleEl.remove();
                        return;
                    }

                    const activeTheme = getCurrentActiveThemeName();
                    const themeOffset = Number(chatFontThemeOffsets[activeTheme] || 0) || 0;
                    const { ratio, fontFamily } = chatFontAutoComp
                        ? computeActiveChatFontCompensationRatio()
                        : { ratio: 1, fontFamily: '' };

                    const compensatedPx = chatFontBasePx * ratio + themeOffset;
                    const finalPx = Math.round(Math.min(30, Math.max(11, compensatedPx)) * 10) / 10;
                    const finalLh = Math.round(Math.min(2.2, Math.max(1.3, chatFontLineHeight)) * 100) / 100;
                    lastMeasuredCompensation = { ratio, finalPx, fontFamily, themeOffset };

                    rootEl.style.setProperty('--tm-locked-chat-font-size', `${finalPx}px`);
                    rootEl.style.setProperty('--tm-locked-chat-line-height', String(finalLh));
                    rootEl.setAttribute('data-tm-chat-font-lock', '1');

                    if (!styleEl) {
                        styleEl = document.createElement('style');
                        styleEl.id = 'tm-chat-font-lock-style';
                        styleEl.textContent = `
/* 美化批量管理器（懒人三改）：聊天消息正文字号固定（严格仅作用于 #chat .mes .mes_text 聊天消息正文，绝不修改底部打字框与界面菜单！） */
html[data-tm-chat-font-lock="1"] body #chat .mes .mes_text,
html[data-tm-chat-font-lock="1"] body #chat .mes .mes_block .mes_text,
html[data-tm-chat-font-lock="1"] body #chat .mes .mes_text p,
html[data-tm-chat-font-lock="1"] body #chat .mes .mes_text q,
html[data-tm-chat-font-lock="1"] body #chat .mes .mes_text em,
html[data-tm-chat-font-lock="1"] body #chat .mes .mes_text i:not([class*="fa-"]),
html[data-tm-chat-font-lock="1"] body #chat .mes .mes_text strong,
html[data-tm-chat-font-lock="1"] body #chat .mes .mes_text b,
html[data-tm-chat-font-lock="1"] body #chat .mes .mes_text u,
html[data-tm-chat-font-lock="1"] body #chat .mes .mes_text s,
html[data-tm-chat-font-lock="1"] body #chat .mes .mes_text del,
html[data-tm-chat-font-lock="1"] body #chat .mes .mes_text li,
html[data-tm-chat-font-lock="1"] body #chat .mes .mes_text blockquote,
html[data-tm-chat-font-lock="1"] body #chat .mes .mes_text font,
html[data-tm-chat-font-lock="1"] body #chat .mes .mes_text span:not([class*="fa-"]):not([class*="icon"]):not([class*="badge"]):not([class*="tag"]) {
    font-size: var(--tm-locked-chat-font-size) !important;
    line-height: var(--tm-locked-chat-line-height) !important;
}
`;
                    }
                    // 始终置于 body 最末尾（晚于主题 <style id="custom-style">），稳压各类主题写死的 .mes_text !important 字号
                    const customSt = document.getElementById('custom-style');
                    const bodyKids = Array.from(document.body.children || []);
                    if (!styleEl.parentElement || (customSt && customSt.parentElement === document.body && bodyKids.indexOf(styleEl) < bodyKids.indexOf(customSt))) {
                        document.body.appendChild(styleEl);
                    }
                }

                if (typeof document !== 'undefined' && document.fonts && typeof document.fonts.addEventListener === 'function') {
                    document.fonts.addEventListener('loadingdone', () => {
                        fontCompRatioCache.clear();
                        if (chatFontLockEnabled) syncChatBodyFontLock();
                    });
                }

                async function openChatFontLockDialog() {
                    armUiActionCooldown(450);
                    const activeTheme = getCurrentActiveThemeName();
                    const activeDisplay = activeTheme ? (activeTheme.replace(/\[.*?\]/g, '').trim() || activeTheme) : '当前主题';

                    const box = document.createElement('div');
                    box.className = 'tm-font-lock-dialog';
                    box.innerHTML = `
                        <div class="day-night-profile-heading">
                            <h4>🔤 聊天消息正文字号固定</h4>
                            <label class="day-night-auto-toggle" title="仅统一锁定聊天消息正文（.mes_text），不改动底部打字输入框与菜单按钮">
                                <span>开启锁定</span>
                                <input type="checkbox" id="tm-font-lock-toggle">
                                <span class="day-night-toggle-track" aria-hidden="true"></span>
                            </label>
                        </div>
                        <p class="tm-preview-hint" style="text-align:left;">说明：仅固定<b>聊天消息正文</b>字号与舒适行高，绝不干涉底部打字输入框及顶栏菜单排版。</p>
                        <div class="tm-font-ctrl-card">
                            <div class="tm-font-ctrl-row">
                                <span>统一基准字号</span>
                                <div class="tm-font-stepper">
                                    <button type="button" class="menu_button" id="tm-font-dec-btn">－</button>
                                    <strong id="tm-font-base-val">15.5 px</strong>
                                    <button type="button" class="menu_button" id="tm-font-inc-btn">＋</button>
                                </div>
                            </div>
                            <input type="range" id="tm-font-base-slider" min="12" max="24" step="0.5" style="width:100%;">
                        </div>
                        <div class="tm-font-ctrl-card">
                            <div class="tm-font-ctrl-row">
                                <span>智能字形视觉补偿</span>
                                <input type="checkbox" id="tm-font-autocomp-toggle">
                            </div>
                            <div class="tm-font-comp-detail" id="tm-font-comp-detail"></div>
                        </div>
                        <div class="tm-font-ctrl-card">
                            <div class="tm-font-ctrl-row">
                                <span>「${escapeHtml(activeDisplay.slice(0, 14))}」专属微调</span>
                                <div class="tm-font-stepper">
                                    <button type="button" class="menu_button" id="tm-font-off-dec">－0.5</button>
                                    <strong id="tm-font-off-val">0 px</strong>
                                    <button type="button" class="menu_button" id="tm-font-off-inc">＋0.5</button>
                                    <button type="button" class="menu_button" id="tm-font-off-reset">重置</button>
                                </div>
                            </div>
                        </div>
                        <div class="tm-font-ctrl-card">
                            <div class="tm-font-ctrl-row">
                                <span>正文舒适行距</span>
                                <div class="tm-font-stepper">
                                    <button type="button" class="menu_button" id="tm-lh-dec">－</button>
                                    <strong id="tm-lh-val">1.68 倍</strong>
                                    <button type="button" class="menu_button" id="tm-lh-inc">＋</button>
                                </div>
                            </div>
                        </div>
                        <div class="tm-font-live-sample" id="tm-font-live-sample">
                            示例正文预览：“外面的雪停了，要去街角的甜品店看看吗？”她轻轻合上书页，眼底带着笑意。
                        </div>
                    `;

                    const toggleEl = box.querySelector('#tm-font-lock-toggle');
                    const sliderEl = box.querySelector('#tm-font-base-slider');
                    const baseValEl = box.querySelector('#tm-font-base-val');
                    const autoCompEl = box.querySelector('#tm-font-autocomp-toggle');
                    const compDetailEl = box.querySelector('#tm-font-comp-detail');
                    const offValEl = box.querySelector('#tm-font-off-val');
                    const lhValEl = box.querySelector('#tm-lh-val');
                    const sampleEl = box.querySelector('#tm-font-live-sample');

                    const applyAndRefreshDialog = () => {
                        fontCompRatioCache.clear();
                        syncChatBodyFontLock();
                        updateCurrentThemeBar();

                        toggleEl.checked = Boolean(chatFontLockEnabled);
                        toggleEl.closest('.day-night-auto-toggle')?.classList.toggle('is-enabled', Boolean(chatFontLockEnabled));
                        sliderEl.value = String(chatFontBasePx);
                        baseValEl.textContent = `${chatFontBasePx} px`;
                        autoCompEl.checked = Boolean(chatFontAutoComp);

                        const curOff = Number(chatFontThemeOffsets[activeTheme] || 0) || 0;
                        offValEl.textContent = `${curOff > 0 ? '+' : ''}${curOff} px`;
                        lhValEl.textContent = `${chatFontLineHeight.toFixed(2)} 倍`;

                        const { ratio, finalPx } = lastMeasuredCompensation;
                        const compDiff = Math.round((chatFontBasePx * (ratio - 1)) * 10) / 10;
                        if (!chatFontLockEnabled) {
                            compDetailEl.textContent = '当前已关闭正文字号锁定，使用各主题原始字号。';
                        } else if (chatFontAutoComp && Math.abs(compDiff) >= 0.3) {
                            compDetailEl.textContent = `检测到当前主题字体偏${compDiff > 0 ? '瘦小' : '宽大'}，已自动视觉补偿 ${compDiff > 0 ? '+' : ''}${compDiff}px → 实际生效 ${finalPx}px`;
                        } else {
                            compDetailEl.textContent = `当前主题字面比例标准 → 实际生效 ${finalPx}px`;
                        }

                        sampleEl.style.fontSize = `${chatFontLockEnabled ? finalPx : chatFontBasePx}px`;
                        sampleEl.style.lineHeight = String(chatFontLineHeight);
                        sampleEl.style.opacity = chatFontLockEnabled ? '1' : '0.62';
                    };

                    toggleEl.addEventListener('change', () => {
                        chatFontLockEnabled = toggleEl.checked;
                        saveJSON(CHAT_FONT_LOCK_ENABLED_KEY, chatFontLockEnabled);
                        applyAndRefreshDialog();
                    });
                    sliderEl.addEventListener('input', () => {
                        chatFontBasePx = Math.min(24, Math.max(12, Number(sliderEl.value) || 15.5));
                        saveJSON(CHAT_FONT_BASE_PX_KEY, chatFontBasePx);
                        applyAndRefreshDialog();
                    });
                    box.querySelector('#tm-font-dec-btn').addEventListener('click', () => {
                        chatFontBasePx = Math.max(12, Math.round((chatFontBasePx - 0.5) * 10) / 10);
                        saveJSON(CHAT_FONT_BASE_PX_KEY, chatFontBasePx);
                        applyAndRefreshDialog();
                    });
                    box.querySelector('#tm-font-inc-btn').addEventListener('click', () => {
                        chatFontBasePx = Math.min(24, Math.round((chatFontBasePx + 0.5) * 10) / 10);
                        saveJSON(CHAT_FONT_BASE_PX_KEY, chatFontBasePx);
                        applyAndRefreshDialog();
                    });
                    autoCompEl.addEventListener('change', () => {
                        chatFontAutoComp = autoCompEl.checked;
                        saveJSON(CHAT_FONT_AUTO_COMP_KEY, chatFontAutoComp);
                        applyAndRefreshDialog();
                    });

                    const updateOffset = (delta, reset = false) => {
                        if (!activeTheme) return;
                        if (reset) {
                            delete chatFontThemeOffsets[activeTheme];
                        } else {
                            const cur = Number(chatFontThemeOffsets[activeTheme] || 0) || 0;
                            const next = Math.min(5, Math.max(-5, Math.round((cur + delta) * 10) / 10));
                            if (next === 0) delete chatFontThemeOffsets[activeTheme];
                            else chatFontThemeOffsets[activeTheme] = next;
                        }
                        saveJSON(CHAT_FONT_THEME_OFFSETS_KEY, chatFontThemeOffsets);
                        applyAndRefreshDialog();
                    };
                    box.querySelector('#tm-font-off-dec').addEventListener('click', () => updateOffset(-0.5));
                    box.querySelector('#tm-font-off-inc').addEventListener('click', () => updateOffset(0.5));
                    box.querySelector('#tm-font-off-reset').addEventListener('click', () => updateOffset(0, true));

                    box.querySelector('#tm-lh-dec').addEventListener('click', () => {
                        chatFontLineHeight = Math.max(1.36, Math.round((chatFontLineHeight - 0.04) * 100) / 100);
                        saveJSON(CHAT_FONT_LINE_HEIGHT_KEY, chatFontLineHeight);
                        applyAndRefreshDialog();
                    });
                    box.querySelector('#tm-lh-inc').addEventListener('click', () => {
                        chatFontLineHeight = Math.min(2.08, Math.round((chatFontLineHeight + 0.04) * 100) / 100);
                        saveJSON(CHAT_FONT_LINE_HEIGHT_KEY, chatFontLineHeight);
                        applyAndRefreshDialog();
                    });

                    applyAndRefreshDialog();
                    await callGenericPopup(box, POPUP_TYPE.DISPLAY, null, { okButton: '完成', wide: true });
                    armUiActionCooldown(420);
                }

                async function openMoveThemesToCategoryDialog(themeNames) {
                    const list = Array.isArray(themeNames) ? themeNames.filter(Boolean) : [];
                    if (list.length === 0) {
                        toastr.info('请先选择要移动的主题。');
                        return;
                    }
                    armUiActionCooldown(450);

                    const isSingle = list.length === 1;
                    const singleName = list[0];
                    const singleDisplay = singleName.replace(/\[.*?\]/g, '').trim() || singleName;
                    const currentTags = isSingle ? getTagsFromThemeName(singleName) : [];

                    const existingCategories = getRandomThemeCategories().filter(c => c && c !== '未分类' && c !== '⭐ 收藏夹');
                    const countByCat = new Map();
                    existingCategories.forEach(cat => {
                        const cnt = Array.from(originalSelect.options)
                            .filter(o => o.value && getTagsFromThemeName(o.value).includes(cat)).length;
                        countByCat.set(cat, cnt);
                    });

                    const box = document.createElement('div');
                    box.className = 'tm-move-category-dialog';
                    box.innerHTML = `
                        <h4>📁 ${isSingle ? `移动到分类 · ${escapeHtml(singleDisplay)}` : `批量移动 ${list.length} 个主题到分类`}</h4>
                        <div class="tm-preview-stats-box">${isSingle ? `当前所在分类：<b>${escapeHtml(currentTags.join('、') || '未分类')}</b>` : `点击下方任一已有分类即可一键移入，也可直接输入新分类名新建并移入。`}</div>
                        <div class="tm-move-new-row">
                            <input type="text" class="text_pole tm-move-folder-input" placeholder="🔍 搜索已有文件夹，或输入新文件夹名...">
                            <button type="button" class="menu_button tm-move-create-btn" disabled>＋ 移至新分类</button>
                        </div>
                        <div class="tm-move-folder-grid"></div>
                        <div class="tm-preview-btn-row" style="justify-content:flex-start;">
                            <button type="button" class="menu_button tm-move-uncat-btn">📤 移出文件夹（归入「未分类」）</button>
                        </div>
                    `;

                    const inputEl = box.querySelector('.tm-move-folder-input');
                    const createBtn = box.querySelector('.tm-move-create-btn');
                    const gridEl = box.querySelector('.tm-move-folder-grid');
                    const uncatBtn = box.querySelector('.tm-move-uncat-btn');

                    let pickedTarget = null;
                    const closePopupAndPick = (targetVal) => {
                        pickedTarget = targetVal;
                        armUiActionCooldown(450);
                        document.querySelector('.popup-button-ok, .popup-button-cancel, .popup-button-close')?.click();
                    };

                    const renderFolderChips = () => {
                        const kw = sanitizeTagText(inputEl.value).toLowerCase();
                        const cleanTyped = sanitizeTagText(inputEl.value);
                        createBtn.disabled = !cleanTyped;
                        createBtn.textContent = cleanTyped ? `＋ 移至「${cleanTyped.slice(0, 10)}」` : '＋ 移至新分类';

                        gridEl.replaceChildren();
                        const matched = kw
                            ? existingCategories.filter(c => c.toLowerCase().includes(kw))
                            : existingCategories;

                        if (matched.length === 0) {
                            const hint = document.createElement('p');
                            hint.className = 'tm-preview-hint';
                            hint.textContent = cleanTyped
                                ? `未找到「${cleanTyped}」，点击右上角按钮即可直接新建该分类并移入！`
                                : '暂无自定义文件夹，请在上方输入名称新建。';
                            gridEl.appendChild(hint);
                            return;
                        }

                        matched.forEach(cat => {
                            const chip = document.createElement('button');
                            chip.type = 'button';
                            chip.className = 'menu_button tm-move-folder-chip';
                            const isCurrent = isSingle && currentTags.length === 1 && currentTags[0] === cat;
                            if (isCurrent) chip.classList.add('is-current-folder');
                            chip.dataset.targetFolder = cat;
                            chip.textContent = `📁 ${cat} (${countByCat.get(cat) || 0})`;
                            chip.title = isCurrent ? `当前已在该分类「${cat}」` : `点击将主题移动到「${cat}」`;
                            chip.addEventListener('click', (ev) => {
                                ev.preventDefault();
                                ev.stopPropagation();
                                closePopupAndPick(cat);
                            });
                            gridEl.appendChild(chip);
                        });
                    };

                    inputEl.addEventListener('input', renderFolderChips);
                    inputEl.addEventListener('keydown', (ev) => {
                        if (ev.key === 'Enter') {
                            const cleanTyped = sanitizeTagText(inputEl.value);
                            if (cleanTyped) {
                                ev.preventDefault();
                                closePopupAndPick(cleanTyped);
                            }
                        }
                    });
                    createBtn.addEventListener('click', (ev) => {
                        ev.preventDefault();
                        ev.stopPropagation();
                        const cleanTyped = sanitizeTagText(inputEl.value);
                        if (cleanTyped) closePopupAndPick(cleanTyped);
                    });
                    uncatBtn.addEventListener('click', (ev) => {
                        ev.preventDefault();
                        ev.stopPropagation();
                        closePopupAndPick('__uncategorized__');
                    });

                    renderFolderChips();
                    await callGenericPopup(box, POPUP_TYPE.DISPLAY, null, { okButton: '取消', wide: true });
                    armUiActionCooldown(420);

                    if (pickedTarget !== null) {
                        const ok = await moveThemesToTargetCategory(list, pickedTarget);
                        if (ok && !isSingle && isBatchEditMode) {
                            selectedForBatch.clear();
                        }
                    }
                }

                function updateThemeViewControls() {
                    const isGallery = themeViewMode === 'gallery';
                    const isColorMode = themeGroupMode === 'color';
                    managerPanel.classList.toggle('gallery-view-mode', isGallery);
                    managerPanel.classList.toggle('color-group-mode', isColorMode);
                    galleryToggleBtn.classList.toggle('selected', isGallery);
                    galleryToggleBtn.setAttribute('aria-pressed', String(isGallery));
                    const toggleLabel = isGallery ? '切换为文件夹列表模式' : '切换为方块缩略图预览模式';
                    galleryToggleBtn.title = toggleLabel;
                    galleryToggleBtn.setAttribute('aria-label', toggleLabel);
                    galleryToggleBtn.innerHTML = isGallery
                        ? '<i class="fa-solid fa-folder-tree"></i><span>列表</span>'
                        : '<i class="fa-solid fa-table-cells"></i><span>预览</span>';
                    reorderModeBtn.disabled = isGallery || isColorMode;
                    expandAllBtn.disabled = isGallery;
                    collapseAllBtn.disabled = isGallery;
                    updateGroupModeBarUI();
                }

                async function setThemeViewMode(nextMode) {
                    const mode = nextMode === 'gallery' ? 'gallery' : 'folders';
                    if (themeViewMode === mode) return;
                    if (mode === 'gallery' && isReorderMode) {
                        isReorderMode = false;
                        managerPanel.classList.remove('reorder-mode');
                        reorderModeBtn.classList.remove('selected');
                        reorderModeBtn.textContent = '🔄 调整顺序';
                    }
                    themeViewMode = mode;
                    if (mode === 'gallery') galleryPage = 1;
                    saveJSON(THEME_VIEW_MODE_KEY, themeViewMode);
                    updateThemeViewControls();
                    await buildThemeUI();
                    if (searchBox.value) searchBox.dispatchEvent(new Event('input'));
                }

                async function renderThemeGallery(allThemes, sortedCategories) {
                    const isColorMode = themeGroupMode === 'color';
                    const themeColorGroupMap = new Map();
                    if (isColorMode) {
                        allThemes.forEach(t => {
                            const c12 = getThemeCachedColor12Sync(t.value);
                            themeColorGroupMap.set(t.value, mapColor12ToActiveGroup(c12, colorGranularity));
                        });
                    }

                    const activeFilterVal = isColorMode ? galleryColorFilter : galleryCategoryFilter;
                    const colorDefs = getActiveColorDefs(colorGranularity);
                    const availableCategories = [
                        { value: '__all__', label: '全部', dot: '', count: allThemes.length },
                        { value: '__favorites__', label: '★ 收藏', dot: '', count: allThemes.filter(theme => favorites.includes(theme.value)).length },
                        ...(isColorMode
                            ? colorDefs.map(def => ({
                                value: def.id,
                                label: def.label,
                                dot: def.dot,
                                count: allThemes.filter(t => themeColorGroupMap.get(t.value) === def.id).length,
                            }))
                            : sortedCategories
                                .filter(category => category !== '⭐ 收藏夹')
                                .map(category => ({
                                    value: category,
                                    label: category,
                                    dot: '',
                                    count: allThemes.filter(theme => theme.tags.includes(category)).length,
                                }))),
                    ].filter(category => category.value === '__all__' || category.count > 0);

                    let effectiveFilter = activeFilterVal;
                    if (!availableCategories.some(category => category.value === effectiveFilter)) {
                        effectiveFilter = '__all__';
                        if (isColorMode) {
                            galleryColorFilter = '__all__';
                            saveJSON(THEME_GALLERY_COLOR_FILTER_KEY, galleryColorFilter);
                        } else {
                            galleryCategoryFilter = '__all__';
                            saveJSON(THEME_GALLERY_FILTER_KEY, galleryCategoryFilter);
                        }
                    }

                    const searchTerm = searchBox.value.trim().toLowerCase();
                    const filteredThemes = allThemes.filter(theme => {
                        const matchesSearch = !searchTerm || theme.display.toLowerCase().includes(searchTerm);
                        if (!matchesSearch) return false;
                        if (effectiveFilter === '__all__') return true;
                        if (effectiveFilter === '__favorites__') return favorites.includes(theme.value);
                        if (isColorMode) return themeColorGroupMap.get(theme.value) === effectiveFilter;
                        return theme.tags.includes(effectiveFilter);
                    });

                    const galleryView = document.createElement('section');
                    galleryView.className = 'theme-gallery-view';
                    const tagBar = document.createElement('div');
                    tagBar.className = 'theme-gallery-tags';
                    tagBar.setAttribute('aria-label', isColorMode ? '按整体色系筛选主题' : '按文件夹筛选主题');
                    availableCategories.forEach(category => {
                        const tag = document.createElement('button');
                        tag.type = 'button';
                        tag.className = 'theme-gallery-tag';
                        tag.dataset.galleryFilter = category.value;
                        tag.classList.toggle('selected', category.value === effectiveFilter);
                        if (category.dot) {
                            tag.innerHTML = `<span class="tm-color-dot" style="background:${escapeHtml(category.dot)}"></span><span>${escapeHtml(category.label)} ${category.count}</span>`;
                        } else {
                            tag.textContent = `${category.label} ${category.count}`;
                        }
                        tag.title = `仅显示「${category.label}」中的主题`;
                        tagBar.appendChild(tag);
                    });

                    const totalPages = Math.max(1, Math.ceil(filteredThemes.length / galleryPageSize));
                    galleryPage = Math.min(Math.max(1, galleryPage), totalPages);
                    const pageStart = (galleryPage - 1) * galleryPageSize;
                    const pageThemes = filteredThemes.slice(pageStart, pageStart + galleryPageSize);

                    const galleryGrid = document.createElement('div');
                    galleryGrid.className = 'theme-gallery-grid';
                    // 只为当前页读取 IndexedDB 预览图；无图旧主题读取本地 JSON 配色生成 0 流量离线仿真预览卡。
                    const previewEntries = await Promise.all(pageThemes.map(async theme => {
                        if (themesWithPreviewImage.has(theme.value)) {
                            try {
                                const blob = await getThemePreviewImage(theme.value);
                                if (blob) {
                                    const imageUrl = URL.createObjectURL(blob);
                                    galleryPreviewUrls.push(imageUrl);
                                    return { theme, imageUrl, palette: null };
                                }
                            } catch (error) {
                                console.warn(`[Theme Manager] 读取主题「${theme.value}」的预览图失败:`, error);
                            }
                        }
                        const palette = await getResolvedOfflinePalette(theme.value, themeBackgroundBindings[theme.value]);
                        return { theme, imageUrl: null, palette };
                    }));

                    previewEntries.forEach(({ theme, imageUrl, palette }) => {
                        const card = document.createElement('article');
                        card.className = 'theme-item theme-gallery-card';
                        card.dataset.value = theme.value;
                        card.tabIndex = 0;
                        const isFavorited = favorites.includes(theme.value);
                        const boundBgName = themeBackgroundBindings[theme.value] || '';
                        const isBound = Boolean(boundBgName);
                        const safeDisplay = escapeHtml(theme.display);
                        const previewMarkup = imageUrl
                            ? `<img class="theme-gallery-thumbnail" src="${imageUrl}" alt="${safeDisplay} 的预览图">`
                            : buildOfflineMiniPreviewHTML(theme.display, palette);
                        const linkTitle = isBound
                            ? `已绑定背景：${escapeHtml(boundBgName)}（点击更换或解绑）`
                            : '为该主题绑定背景图';
                        card.innerHTML = `
                            <div class="theme-gallery-media">
                                ${previewMarkup}
                                <div class="theme-gallery-quick-actions">
                                    <button type="button" class="link-bg-btn ${isBound ? 'linked' : ''}" title="${linkTitle}">🔗</button>
                                    <button type="button" class="preview-btn ${imageUrl ? 'has-preview' : ''}" title="${imageUrl ? '查看、重拍或更换预览图' : '抓拍、粘贴或上传预览图'}">📷</button>
                                    <button type="button" class="favorite-btn" title="收藏">${isFavorited ? '★' : '☆'}</button>
                                </div>
                            </div>
                            <div class="theme-gallery-caption">
                                <span class="theme-item-name" title="${escapeHtml(theme.value)}">${safeDisplay}</span>
                                <span class="theme-gallery-active-dot" title="当前正在使用"></span>
                            </div>`;
                        galleryGrid.appendChild(card);
                    });

                    const pager = document.createElement('div');
                    pager.className = 'theme-gallery-pager';
                    const createPageButton = (label, page, title) => {
                        const button = document.createElement('button');
                        button.type = 'button';
                        button.className = 'theme-gallery-page-btn menu_button';
                        button.dataset.galleryPage = String(page);
                        button.textContent = label;
                        button.title = title;
                        button.disabled = page < 1 || page > totalPages || page === galleryPage;
                        return button;
                    };
                    const pageInfo = document.createElement('span');
                    pageInfo.className = 'theme-gallery-page-info';
                    pageInfo.textContent = filteredThemes.length === 0
                        ? '没有主题'
                        : `${pageStart + 1}-${Math.min(pageStart + galleryPageSize, filteredThemes.length)} / ${filteredThemes.length} · ${galleryPage} / ${totalPages} 页`;
                    const pageSizeSelect = document.createElement('select');
                    pageSizeSelect.className = 'theme-gallery-page-size text_pole';
                    pageSizeSelect.setAttribute('aria-label', '每页显示主题数量');
                    GALLERY_PAGE_SIZES.forEach(size => pageSizeSelect.add(new Option(`${size} / 页`, String(size))));
                    pageSizeSelect.value = String(galleryPageSize);
                    pager.append(
                        createPageButton('«', 1, '首页'),
                        createPageButton('‹', galleryPage - 1, '上一页'),
                        pageInfo,
                        createPageButton('›', galleryPage + 1, '下一页'),
                        createPageButton('»', totalPages, '末页'),
                        pageSizeSelect,
                    );

                    const emptyState = document.createElement('p');
                    emptyState.className = 'theme-gallery-empty';
                    emptyState.hidden = filteredThemes.length > 0;
                    emptyState.textContent = searchTerm ? '没有找到匹配的主题。' : '这个分类暂时没有主题。';
                    galleryView.append(pager, tagBar, galleryGrid, emptyState);
                    contentWrapper.appendChild(galleryView);
                }

                async function redrawThemeGallery() {
                    revokeGalleryPreviewUrls();
                    contentWrapper.innerHTML = '';
                    await renderThemeGallery(allParsedThemes, gallerySortedCategories);
                    updateActiveState();
                }

                let buildThemeUIPromise = null;
                let buildThemeUIQueued = false;
                async function buildThemeUI() {
                    if (buildThemeUIPromise) {
                        buildThemeUIQueued = true;
                        return buildThemeUIPromise;
                    }
                    buildThemeUIPromise = (async () => {
                        do {
                            buildThemeUIQueued = false;
                            await buildThemeUICore();
                        } while (buildThemeUIQueued);
                    })().finally(() => {
                        buildThemeUIPromise = null;
                    });
                    return buildThemeUIPromise;
                }

                async function buildThemeUICore() {
                    const scrollTop = contentWrapper.scrollTop;
                    revokeGalleryPreviewUrls();
                    contentWrapper.innerHTML = '正在加载主题...';
                    try {
                        // 【手机 Termux 防崩核心】彻底取消构建 UI 时全量请求 /api/settings/get（上百 MB 主题 JSON 会直接撑爆手机浏览器内存）！
                        // 直接从 DOM 中的 #themes 下拉列表零内存开销读取全部主题名，0 网络请求、0 大对象驻留！
                        allThemeObjects = [];
                        recordCurrentActiveThemePaletteFromMemory();
                        contentWrapper.innerHTML = '';

                        allParsedThemes = Array.from(originalSelect.options).map(option => {
                            const themeName = option.value;
                            if (!themeName) return null;
                            const tags = getTagsFromThemeName(themeName);
                            const displayName = themeName.replace(/\[.*?\]/g, '').trim() || themeName;
                            return { value: themeName, display: displayName, tags: tags };
                        }).filter(Boolean);

                        await autoHealOrphanedPreviewsAndBindings(allParsedThemes);
                        updateGroupModeBarUI();
                        if (hasInitializedThemeList) {
                            if (themeGroupMode === 'color') {
                                ensureAllThemeColorsClassified({ force: false });
                            } else if (themeViewMode === 'gallery') {
                                scheduleAutoPaletteIndexIfNeeded();
                            }
                        }

                        const allCategories = new Set(allParsedThemes.flatMap(t => t.tags));
                        
                        let savedOrder = loadJSON(CATEGORY_ORDER_KEY, []);
                        const savedOrderSet = new Set(savedOrder);
                        const newCategories = Array.from(allCategories).filter(cat => !savedOrderSet.has(cat) && cat !== '未分类' && cat !== '⭐ 收藏夹');

                        const currentOrder = [...savedOrder.filter(cat => allCategories.has(cat)), ...newCategories.sort((a, b) => a.localeCompare(b, 'zh-CN'))];
                        saveJSON(CATEGORY_ORDER_KEY, currentOrder);
                        
                        const categoryOrderMap = new Map(currentOrder.map((cat, index) => [cat, index]));
                        
                        const specialCategories = ['⭐ 收藏夹', '未分类'];
                        const sortedNormalCategories = Array.from(allCategories)
                            .filter(cat => !specialCategories.includes(cat))
                            .sort((a, b) => (categoryOrderMap.get(a) ?? Infinity) - (categoryOrderMap.get(b) ?? Infinity));
                        
                        const sortedCategories = ['⭐ 收藏夹', ...sortedNormalCategories];
                        if (allCategories.has('未分类')) {
                            sortedCategories.push('未分类');
                        }
                        gallerySortedCategories = sortedCategories;

                        if (themeViewMode === 'gallery') {
                            await renderThemeGallery(allParsedThemes, sortedCategories);
                            contentWrapper.scrollTop = scrollTop;
                            updateActiveState();
                            return;
                        }

                        const collapsedFolders = new Set(loadJSON(COLLAPSED_FOLDERS_KEY, []));
                        const isColorMode = themeGroupMode === 'color';
                        const themeColorGroupMap = new Map();
                        if (isColorMode) {
                            allParsedThemes.forEach(t => {
                                const c12 = getThemeCachedColor12Sync(t.value);
                                themeColorGroupMap.set(t.value, mapColor12ToActiveGroup(c12, colorGranularity));
                            });
                        }

                        const effectiveListCategories = isColorMode
                            ? ['⭐ 收藏夹', ...getActiveColorDefs(colorGranularity).map(d => d.id)]
                            : sortedCategories;

                        effectiveListCategories.forEach(category => {
                            const themesInCategory = (category === '⭐ 收藏夹')
                                ? allParsedThemes.filter(t => favorites.includes(t.value))
                                : (isColorMode
                                    ? allParsedThemes.filter(t => themeColorGroupMap.get(t.value) === category)
                                    : allParsedThemes.filter(t => t.tags.includes(category)));
                            if (themesInCategory.length === 0 && (isColorMode ? category !== '⭐ 收藏夹' : (category !== '未分类' && category !== '⭐ 收藏夹'))) return;

                            const categoryDiv = document.createElement('div');
                            categoryDiv.className = 'theme-category';
                            categoryDiv.dataset.categoryName = category;
                            const title = document.createElement('div');
                            title.className = 'theme-category-title';

                            const isEditableCustomFolder = !isColorMode && category !== '未分类' && category !== '⭐ 收藏夹';
                            title.dataset.editableFolder = isEditableCustomFolder ? '1' : '0';
                            title.draggable = Boolean(isEditableCustomFolder && isReorderMode);

                            let titleHTML = '';
                            if (isEditableCustomFolder) {
                                titleHTML += `<input type="checkbox" class="folder-select-checkbox" title="选择文件夹进行批量操作">`;
                            }
                            const colorDotHex = isColorMode ? COLOR_DOT_MAP.get(category) : '';
                            if (colorDotHex) {
                                titleHTML += `<span class="tm-folder-color-label"><span class="tm-color-dot" style="background:${escapeHtml(colorDotHex)}"></span><span>${escapeHtml(category)}</span><span class="tm-folder-count">${themesInCategory.length}</span></span>`;
                            } else {
                                titleHTML += `<span>${escapeHtml(category)} <small style="opacity:0.68;font-weight:normal;">(${themesInCategory.length})</small></span>`;
                            }
                            if (isEditableCustomFolder) {
                                titleHTML += `
                                    <div class="folder-buttons">
                                        <button class="rename-folder-btn" title="重命名文件夹">✏️</button>
                                        <button class="dissolve-folder-btn" title="解散此文件夹">解散</button>
                                    </div>
                                    <div class="folder-reorder-buttons">
                                        <button class="move-folder-up-btn" title="上移">🔼</button>
                                        <button class="move-folder-down-btn" title="下移">🔽</button>
                                    </div>
                                `;
                            }
                            title.innerHTML = titleHTML;

                            const list = document.createElement('ul');
                            list.className = 'theme-list';
                            list.style.display = collapsedFolders.has(category) ? 'none' : 'block';

                            themesInCategory.forEach(theme => {
                                const item = document.createElement('li');
                                item.className = 'theme-item';
                                item.dataset.value = theme.value;
                                const isFavorited = favorites.includes(theme.value);
                                const starCharacter = isFavorited ? '★' : '☆';
                                const isBound = !!themeBackgroundBindings[theme.value];
                                const hasPreview = themesWithPreviewImage.has(theme.value);

                                item.innerHTML = `
                                    <span class="theme-item-name">${theme.display}</span>
                                    <div class="theme-item-buttons">
                                        <button type="button" class="link-bg-btn ${isBound ? 'linked' : ''}" title="关联背景图">🔗</button>
                                        <button type="button" class="unbind-bg-btn" style="display: ${isBound ? 'inline-block' : 'none'}" title="解绑背景">🚫</button>
                                        <button type="button" class="preview-btn ${hasPreview ? 'has-preview' : ''}" title="${hasPreview ? '预览图（点击查看/替换）' : '预览图（点击上传）'}">📷</button>
                                        <button type="button" class="favorite-btn" title="收藏">${starCharacter}</button>
                                        <button type="button" class="move-category-btn" title="移动到分类文件夹">📁</button>
                                        <button type="button" class="rename-btn" title="重命名">✏️</button>
                                        <button type="button" class="delete-btn" title="删除">🗑️</button>
                                    </div>`;
                                list.appendChild(item);
                            });

                            categoryDiv.appendChild(title);
                            categoryDiv.appendChild(list);
                            contentWrapper.appendChild(categoryDiv);
                        });
                        
                        contentWrapper.scrollTop = scrollTop;
                        updateActiveState();

                    } catch (err) {
                        contentWrapper.innerHTML = '加载主题失败，请检查浏览器控制台获取更多信息。';
                    }
                }

                function getCurrentActiveThemeName() {
                    return originalSelect.value || (powerUserSettings && powerUserSettings.theme) || '';
                }

                function updateCurrentThemeBar() {
                    const currentValue = getCurrentActiveThemeName();
                    if (!currentValue) {
                        currentThemeNameEl.textContent = '未选择主题';
                        currentThemeNameEl.title = '';
                        currentThemeTagsEl.replaceChildren();
                        currentFavBtn.textContent = '☆';
                        currentFavBtn.classList.remove('is-favorited');
                        currentPreviewBtn.classList.remove('has-preview');
                        return;
                    }

                    const displayName = currentValue.replace(/\[.*?\]/g, '').trim() || currentValue;
                    const tags = getTagsFromThemeName(currentValue);
                    const isFavorited = favorites.includes(currentValue);
                    const hasPreview = themesWithPreviewImage.has(currentValue);

                    currentThemeNameEl.textContent = displayName;
                    currentThemeNameEl.title = `当前完整主题名：${currentValue}`;

                    currentThemeTagsEl.replaceChildren();
                    tags.forEach(tag => {
                        const chip = document.createElement('button');
                        chip.type = 'button';
                        chip.className = 'tm-current-tag-chip';
                        chip.dataset.tag = tag;
                        chip.textContent = `[${tag}]`;
                        chip.title = `点击查看分类「${tag}」`;
                        currentThemeTagsEl.appendChild(chip);
                    });

                    currentFavBtn.textContent = isFavorited ? '★' : '☆';
                    currentFavBtn.classList.toggle('is-favorited', isFavorited);
                    currentFavBtn.title = isFavorited ? '已收藏（点击从收藏夹移除）' : '一键收藏当前主题';

                    currentPreviewBtn.classList.toggle('has-preview', hasPreview);
                    currentPreviewBtn.title = hasPreview
                        ? '当前主题已有预览图（点击查看 / 重拍 / 粘贴 / 更换）'
                        : '为当前主题抓拍界面、粘贴截图或上传预览图';

                    const boundBgNow = themeBackgroundBindings[currentValue] || '';
                    if (currentLinkBgBtn) {
                        currentLinkBgBtn.classList.toggle('is-bound-bg', Boolean(boundBgNow));
                        currentLinkBgBtn.title = boundBgNow
                            ? `当前主题已绑定背景：${boundBgNow}（点击更换或解绑）`
                            : '为当前使用的主题绑定背景图';
                    }
                    if (fontLockBtn) {
                        fontLockBtn.classList.toggle('is-active-fontlock', Boolean(chatFontLockEnabled));
                        const offVal = Number(chatFontThemeOffsets[currentValue] || 0) || 0;
                        fontLockBtn.title = chatFontLockEnabled
                            ? `聊天正文字号固定：已开启（基准 ${chatFontBasePx}px${offVal ? `，本主题微调 ${offVal > 0 ? '+' : ''}${offVal}px` : ''}，仅管聊天正文；点击调节）`
                            : '聊天正文字号固定：已关闭（点击开启并统一所有主题的聊天正文字号）';
                    }
                    if (opaqueShieldBtn) {
                        opaqueShieldBtn.classList.toggle('is-active-shield', Boolean(opaquePanelsEnabled));
                        opaqueShieldBtn.title = opaquePanelsEnabled
                            ? '界面防透底护眼模式：已开启（自动为设置抽屉、背景页与扩展菜单垫上同色系不透明底色，防止主页文字透出；点击可关闭）'
                            : '界面防透底护眼模式：已关闭（点击开启，防止其他界面透明透出聊天主页文字）';
                    }

                    previewSettingsBtn.classList.toggle('auto-capture-on', Boolean(autoCapturePreview));
                    previewSettingsBtn.title = autoCapturePreview
                        ? '预览图设置（使用后自动抓拍：已开启）'
                        : '预览图设置（使用后自动抓拍：已关闭）';
                }

                function updateActiveState() {
                    const currentValue = getCurrentActiveThemeName();
                    managerPanel.querySelectorAll('.theme-item').forEach(item => {
                        item.classList.toggle('active', item.dataset.value === currentValue);
                    });
                    updateCurrentThemeBar();
                }

                async function updatePreviewIndicatorsInPlace(themeName, newBlob) {
                    if (!themeName) return;
                    const hasPreview = Boolean(newBlob) || themesWithPreviewImage.has(themeName);
                    updateCurrentThemeBar();

                    classifySingleThemeColor(themeName, { force: true }).catch(() => {});
                    const matchingItems = Array.from(managerPanel.querySelectorAll('.theme-item'))
                        .filter(el => el.dataset.value === themeName);

                    for (const item of matchingItems) {
                        const previewBtn = item.querySelector('.preview-btn');
                        if (previewBtn) {
                            previewBtn.classList.toggle('has-preview', hasPreview);
                            previewBtn.title = hasPreview ? '预览图（点击查看/重拍/替换）' : '预览图（点击抓拍/粘贴/上传）';
                        }
                        if (item.classList.contains('theme-gallery-card')) {
                            const media = item.querySelector('.theme-gallery-media');
                            const actions = media?.querySelector('.theme-gallery-quick-actions');
                            if (media && actions) {
                                Array.from(media.children).forEach(child => {
                                    if (child !== actions) child.remove();
                                });
                                if (hasPreview) {
                                    const blobToRender = newBlob || await getThemePreviewImage(themeName);
                                    if (blobToRender) {
                                        const objUrl = URL.createObjectURL(blobToRender);
                                        galleryPreviewUrls.push(objUrl);
                                        const img = document.createElement('img');
                                        img.className = 'theme-gallery-thumbnail';
                                        img.src = objUrl;
                                        img.alt = `${themeName} 的预览图`;
                                        media.insertBefore(img, actions);
                                        continue;
                                    }
                                }
                                const displayName = themeName.replace(/\[.*?\]/g, '').trim() || themeName;
                                const palette = await getResolvedOfflinePalette(themeName, themeBackgroundBindings[themeName]);
                                const temp = document.createElement('div');
                                temp.innerHTML = buildOfflineMiniPreviewHTML(displayName, palette).trim();
                                if (temp.firstElementChild) {
                                    media.insertBefore(temp.firstElementChild, actions);
                                }
                            }
                        }
                    }
                }

                function scheduleAutoCaptureForActiveTheme(targetThemeName, delayMs = 1800) {
                    if (autoCaptureTimer) {
                        clearTimeout(autoCaptureTimer);
                        autoCaptureTimer = null;
                    }
                    if (!autoCapturePreview || !targetThemeName || themesWithPreviewImage.has(targetThemeName)) {
                        return;
                    }
                    autoCaptureTimer = setTimeout(async () => {
                        autoCaptureTimer = null;
                        if (!autoCapturePreview || isCapturingPreview || document.hidden) return;
                        if (getCurrentActiveThemeName() !== targetThemeName) return;
                        if (themesWithPreviewImage.has(targetThemeName)) return;

                        // 若当前还在酒馆欢迎页（无聊天消息框 .mes），暂不抓拍，等点进聊天出现真实消息框后再自动拍
                        if (!pickTargetMessagesForCapture().primaryMes) return;
                        isCapturingPreview = true;
                        try {
                            const blob = await captureCurrentTavernThumbnail({ allowSyntheticIfEmpty: false });
                            if (!blob || getCurrentActiveThemeName() !== targetThemeName) return;
                            await saveThemePreviewImage(targetThemeName, blob);
                            await updatePreviewIndicatorsInPlace(targetThemeName, blob);
                        } catch (err) {
                            console.warn('[Theme Manager] 自动抓拍预览图失败:', err);
                        } finally {
                            isCapturingPreview = false;
                        }
                    }, delayMs);
                }

                async function ensureThemeListInitialized() {
                    if (hasInitializedThemeList) return;
                    if (initThemeListPromise) return initThemeListPromise;
                    initThemeListPromise = (async () => {
                        await refreshPreviewImageKeysCache();
                        await buildThemeUI();
                        hasInitializedThemeList = true;
                        if (content.style.maxHeight !== '0px' && content.style.maxHeight !== '') {
                            content.style.maxHeight = '';
                        }
                        // 抽屉打开后：1) 后台单次建立全部旧主题的 180B 真实配色缓存并立即释放内存；2) 若当前正在使用的主题尚无预览图且已在角色聊天内，自动静默抓拍
                        scheduleAutoPaletteIndexIfNeeded();
                        scheduleAutoCaptureForActiveTheme(getCurrentActiveThemeName(), 850);
                    })().finally(() => {
                        initThemeListPromise = null;
                    });
                    return initThemeListPromise;
                }

                async function locateCurrentThemeInView() {
                    await ensureThemeListInitialized();
                    const currentValue = getCurrentActiveThemeName();
                    if (!currentValue) {
                        toastr.info('当前未检测到正在使用的主题。');
                        return;
                    }

                    if (searchBox.value.trim()) {
                        searchBox.value = '';
                        if (themeViewMode !== 'gallery') {
                            await buildThemeUI();
                        }
                    }

                    if (themeViewMode === 'gallery') {
                        const isColorMode = themeGroupMode === 'color';
                        const activeF = isColorMode ? galleryColorFilter : galleryCategoryFilter;
                        const matchesFilter = (theme) => {
                            if (activeF === '__all__') return true;
                            if (activeF === '__favorites__') return favorites.includes(theme.value);
                            if (isColorMode) {
                                return mapColor12ToActiveGroup(getThemeCachedColor12Sync(theme.value), colorGranularity) === activeF;
                            }
                            return theme.tags.includes(activeF);
                        };
                        let filtered = allParsedThemes.filter(matchesFilter);
                        let idx = filtered.findIndex(t => t.value === currentValue);
                        if (idx === -1) {
                            if (isColorMode) {
                                galleryColorFilter = '__all__';
                                saveJSON(THEME_GALLERY_COLOR_FILTER_KEY, galleryColorFilter);
                            } else {
                                galleryCategoryFilter = '__all__';
                                saveJSON(THEME_GALLERY_FILTER_KEY, galleryCategoryFilter);
                            }
                            filtered = allParsedThemes;
                            idx = filtered.findIndex(t => t.value === currentValue);
                        }
                        if (idx === -1) {
                            toastr.warning('在当前主题列表中未找到该主题。');
                            return;
                        }
                        galleryPage = Math.floor(idx / galleryPageSize) + 1;
                        await redrawThemeGallery();
                        const activeCard = contentWrapper.querySelector('.theme-gallery-card.active');
                        if (activeCard) {
                            activeCard.scrollIntoView({ behavior: 'smooth', block: 'center' });
                            activeCard.classList.remove('tm-locate-flash');
                            void activeCard.offsetWidth;
                            activeCard.classList.add('tm-locate-flash');
                        }
                        return;
                    }

                    const tags = getTagsFromThemeName(currentValue);
                    const targetCategoryName = themeGroupMode === 'color'
                        ? mapColor12ToActiveGroup(getThemeCachedColor12Sync(currentValue), colorGranularity)
                        : (tags[0] || (favorites.includes(currentValue) ? '⭐ 收藏夹' : '未分类'));
                    let categoryDiv = Array.from(contentWrapper.querySelectorAll('.theme-category'))
                        .find(div => div.dataset.categoryName === targetCategoryName);
                    if (!categoryDiv) {
                        const escapedCur = cssEscapeSafe(currentValue);
                        categoryDiv = Array.from(contentWrapper.querySelectorAll('.theme-category'))
                            .find(div => div.querySelector(`.theme-item[data-value="${escapedCur}"]`));
                    }
                    if (!categoryDiv) {
                        toastr.warning('在列表中未找到当前主题。');
                        return;
                    }

                    const list = categoryDiv.querySelector('.theme-list');
                    const catName = categoryDiv.dataset.categoryName;
                    if (list && list.style.display === 'none') {
                        list.style.display = 'block';
                        const collapsedFolders = loadJSON(COLLAPSED_FOLDERS_KEY, []).filter(name => name !== catName);
                        saveJSON(COLLAPSED_FOLDERS_KEY, collapsedFolders);
                    }

                    const targetItem = Array.from(categoryDiv.querySelectorAll('.theme-item'))
                        .find(item => item.dataset.value === currentValue);
                    if (targetItem) {
                        targetItem.scrollIntoView({ behavior: 'smooth', block: 'center' });
                        targetItem.classList.remove('tm-locate-flash');
                        void targetItem.offsetWidth;
                        targetItem.classList.add('tm-locate-flash');
                    }
                }

                async function openThemePreviewDialog(themeName) {
                    if (!themeName) {
                        toastr.info('请先选择一个主题。');
                        return;
                    }
                    const displayName = themeName.replace(/\[.*?\]/g, '').trim() || themeName;
                    const popupContent = document.createElement('div');
                    popupContent.className = 'tm-preview-dialog';

                    const heading = document.createElement('h4');
                    heading.textContent = `🖼️ 预览图 · ${displayName} (v1.0.1)`;
                    const stage = document.createElement('div');
                    stage.className = 'tm-preview-stage';
                    const statusHint = document.createElement('p');
                    statusHint.className = 'tm-preview-hint';
                    const btnRow = document.createElement('div');
                    btnRow.className = 'tm-preview-btn-row';

                    const captureBtn = document.createElement('button');
                    captureBtn.type = 'button';
                    captureBtn.className = 'menu_button';

                    const pasteBtn = document.createElement('button');
                    pasteBtn.type = 'button';
                    pasteBtn.className = 'menu_button';
                    pasteBtn.textContent = '📋 粘贴截图';
                    pasteBtn.title = '从系统剪贴板直接粘贴截图（也可以直接按 Ctrl+V）';

                    const uploadBtn = document.createElement('button');
                    uploadBtn.type = 'button';
                    uploadBtn.className = 'menu_button';
                    uploadBtn.textContent = '🖼️ 上传本地图';

                    const deleteImgBtn = document.createElement('button');
                    deleteImgBtn.type = 'button';
                    deleteImgBtn.className = 'menu_button day-night-delete-profile';
                    deleteImgBtn.textContent = '🗑️ 删除预览图';

                    btnRow.append(captureBtn, pasteBtn, uploadBtn, deleteImgBtn);
                    popupContent.append(heading, stage, btnRow, statusHint);

                    let stageImgUrl = null;
                    const revokeStageUrl = () => {
                        if (stageImgUrl) {
                            URL.revokeObjectURL(stageImgUrl);
                            stageImgUrl = null;
                        }
                    };

                    const renderDialogState = async () => {
                        revokeStageUrl();
                        const isActiveNow = getCurrentActiveThemeName() === themeName;
                        captureBtn.textContent = isActiveNow ? '📸 抓拍当前画面' : '⚡ 切换并抓拍';
                        captureBtn.title = isActiveNow
                            ? '立即将当前酒馆界面抓拍为该主题的轻量缩略图（约 10KB）'
                            : '先切换到该主题，再自动抓拍当前界面作为预览图';

                        const blob = themesWithPreviewImage.has(themeName) ? await getThemePreviewImage(themeName) : null;
                        if (blob) {
                            stageImgUrl = URL.createObjectURL(blob);
                            stage.innerHTML = `<img src="${stageImgUrl}" alt="${escapeHtml(displayName)} 预览图">`;
                            const kb = Math.max(1, Math.round(blob.size / 102.4) / 10);
                            statusHint.textContent = `已存本地预览图（${kb} KB，不耗流量）· 支持直接按 Ctrl+V 粘贴新截图覆盖`;
                            deleteImgBtn.style.display = '';
                        } else {
                            const palette = await getResolvedOfflinePalette(themeName, themeBackgroundBindings[themeName]);
                            stage.innerHTML = buildOfflineMiniPreviewHTML(displayName, palette);
                            statusHint.textContent = '当前为 0 流量离线配色模拟预览 · 可抓拍界面、按 Ctrl+V 粘贴截图或上传图片';
                            deleteImgBtn.style.display = 'none';
                        }
                    };

                    const saveCompressedAndRefresh = async (rawBlob, sourceLabel) => {
                        const compressed = await compressImageBlob(rawBlob, 480, 360, 0.78);
                        await saveThemePreviewImage(themeName, compressed);
                        await updatePreviewIndicatorsInPlace(themeName, compressed);
                        await renderDialogState();
                        const kb = Math.max(1, Math.round((compressed?.size || 0) / 102.4) / 10);
                        toastr.success(`已通过${sourceLabel}保存预览图（${kb} KB）！`);
                    };

                    captureBtn.addEventListener('click', async () => {
                        captureBtn.disabled = true;
                        try {
                            if (getCurrentActiveThemeName() !== themeName) {
                                await ensureNativeThemeFresh(themeName);
                                originalSelect.value = themeName;
                                originalSelect.dispatchEvent(new Event('change'));
                                await new Promise(r => setTimeout(r, 1100));
                            }
                            const hasRealChatMes = Boolean(pickTargetMessagesForCapture({ preferViewport: true }).primaryMes);
                            const snap = await captureCurrentTavernThumbnail({ allowSyntheticIfEmpty: true, preferViewport: true });
                            if (!snap) {
                                toastr.error(hasRealChatMes
                                    ? '当前浏览器内核拦截了画面生成，建议使用右侧「📋 粘贴截图」或「🖼️ 上传本地图」。'
                                    : '当前未检测到打开的聊天消息，请先点进任意角色聊天界面后再试！');
                                return;
                            }
                            if (!hasRealChatMes) {
                                toastr.info('提示：当前未打开聊天记录，已用示例气泡生成预览；进入聊天界面后重拍效果更佳！');
                            }
                            await saveThemePreviewImage(themeName, snap);
                            await updatePreviewIndicatorsInPlace(themeName, snap);
                            await renderDialogState();
                            const kb = Math.max(1, Math.round(snap.size / 102.4) / 10);
                            const nowTime = new Date().toTimeString().slice(0, 8);
                            statusHint.textContent = `已更新本地预览图（${kb} KB · 更新于 ${nowTime}，不耗流量）`;
                            toastr.success(`已按当前屏幕位置重新抓拍（${kb} KB）！`);
                        } finally {
                            captureBtn.disabled = false;
                        }
                    });

                    pasteBtn.addEventListener('click', async () => {
                        if (!navigator.clipboard || typeof navigator.clipboard.read !== 'function') {
                            toastr.info('当前浏览器不支持按钮读取剪贴板，请直接在此窗口按 Ctrl+V（或长按粘贴）！');
                            return;
                        }
                        try {
                            const items = await navigator.clipboard.read();
                            for (const item of items) {
                                const imgType = item.types.find(t => t.startsWith('image/'));
                                if (imgType) {
                                    const blob = await item.getType(imgType);
                                    await saveCompressedAndRefresh(blob, '剪贴板粘贴');
                                    return;
                                }
                            }
                            toastr.warning('剪贴板里没有检测到图片，请先截屏复制后再试。');
                        } catch (_err) {
                            toastr.info('请直接在此弹窗按下键盘 Ctrl+V 粘贴截图！');
                        }
                    });

                    uploadBtn.addEventListener('click', () => {
                        pendingPreviewThemeName = themeName;
                        previewImageFileInput.click();
                    });

                    deleteImgBtn.addEventListener('click', async () => {
                        await deleteThemePreviewImage(themeName);
                        await updatePreviewIndicatorsInPlace(themeName, null);
                        await renderDialogState();
                        toastr.success('已移除预览图，已恢复离线配色预览。');
                    });

                    const onWindowPaste = async (e) => {
                        const items = e.clipboardData?.items;
                        if (!items) return;
                        for (const item of items) {
                            if (item.type && item.type.startsWith('image/')) {
                                e.preventDefault();
                                const file = item.getAsFile();
                                if (file) {
                                    await saveCompressedAndRefresh(file, '快捷键粘贴');
                                }
                                return;
                            }
                        }
                    };

                    window.addEventListener('paste', onWindowPaste);
                    activePreviewDialogUpdater = async (updatedThemeName) => {
                        if (updatedThemeName === themeName) {
                            await renderDialogState();
                        }
                    };

                    try {
                        await renderDialogState();
                        await callGenericPopup(popupContent, POPUP_TYPE.DISPLAY, null, { wide: true });
                    } finally {
                        window.removeEventListener('paste', onWindowPaste);
                        activePreviewDialogUpdater = null;
                        revokeStageUrl();
                    }
                }

                async function openPreviewSettingsDialog() {
                    const popupContent = document.createElement('div');
                    popupContent.className = 'tm-preview-settings-dialog';
                    popupContent.innerHTML = `
                        <div class="day-night-profile-heading">
                            <h4>⚙️ 预览图与自动抓拍设置 · v1.0.1</h4>
                            <label class="day-night-auto-toggle" title="切换到没有预览图的主题时，自动生成约 10KB 的本地缩略图">
                                <span>自动抓拍</span>
                                <input type="checkbox" id="tm-auto-capture-checkbox" aria-label="开启使用后自动抓拍预览图">
                                <span class="day-night-toggle-track" aria-hidden="true"></span>
                            </label>
                        </div>
                        <div class="tm-preview-stats-box" id="tm-preview-stats-box">正在统计本地预览图缓存...</div>
                        <div class="tm-preview-btn-row">
                            <button type="button" class="menu_button" id="tm-sync-palettes-btn" title="手动刷新所有未抓拍旧主题的离线真实配色摘要">🎨 同步旧主题配色</button>
                            <button type="button" class="menu_button day-night-delete-profile" id="tm-clear-previews-btn">🧹 清空所有预览图</button>
                        </div>
                        <p class="tm-preview-hint">说明：面板外面的「📤 导出配置 / 📥 导入配置」已合并包含全部预览缩略图与绑定设置，清理浏览器网站数据前只需点一次导出配置即可一键全备份。</p>
                    `;

                    const autoCheckbox = popupContent.querySelector('#tm-auto-capture-checkbox');
                    const statsBox = popupContent.querySelector('#tm-preview-stats-box');
                    const syncPalettesBtn = popupContent.querySelector('#tm-sync-palettes-btn');
                    const clearBtn = popupContent.querySelector('#tm-clear-previews-btn');
                    syncPalettesBtn?.addEventListener('click', () => syncAllOfflineThemePalettesOnce());

                    autoCheckbox.checked = Boolean(autoCapturePreview);
                    const refreshStats = async () => {
                        try {
                            const { count, totalBytes } = await getPreviewStorageStats();
                            const sizeText = totalBytes >= 1024 * 1024
                                ? `${(totalBytes / (1024 * 1024)).toFixed(2)} MB`
                                : `${Math.round(totalBytes / 1024)} KB`;
                            statsBox.innerHTML = `已缓存真实预览图：<b>${count}</b> 张（共占 <b>${sizeText}</b>，独立存于浏览器本地数据库）`;
                            clearBtn.disabled = count === 0;
                        } catch (_err) {
                            statsBox.textContent = '统计预览图缓存失败。';
                        }
                    };

                    autoCheckbox.addEventListener('change', () => {
                        autoCapturePreview = autoCheckbox.checked;
                        saveJSON(AUTO_CAPTURE_PREVIEW_KEY, autoCapturePreview);
                        updateCurrentThemeBar();
                        toastr.info(autoCapturePreview ? '已开启：切换到无图主题时将自动保存缩略图。' : '已关闭自动抓拍预览图。');
                        if (autoCapturePreview) {
                            scheduleAutoCaptureForActiveTheme(getCurrentActiveThemeName(), 800);
                        }
                    });



                    clearBtn.addEventListener('click', async () => {
                        if (!confirm('确定要清空本地保存的所有主题预览图吗？（不会删除任何主题文件，清空后将恢复离线配色模拟显示）')) return;
                        await clearAllPreviewImages();
                        await refreshStats();
                        await buildThemeUI();
                        toastr.success('已清空所有本地预览图缓存。');
                    });

                    await refreshStats();
                    await callGenericPopup(popupContent, POPUP_TYPE.DISPLAY, null, { wide: true });
                }
                
                async function performBatchRename(renameLogic) {
                    if (selectedForBatch.size === 0) { toastr.info('请先选择至少一个主题。'); return; }
                    showLoader();
                    
                    let successCount = 0;
                    let errorCount = 0;
                    let skippedCount = 0;
                    const currentThemes = await getAllThemesFromAPI();

                    for (const oldName of selectedForBatch) {
                        try {
                            let themeObject = currentThemes.find(t => t.name === oldName);
                            if (!themeObject) {
                                console.warn(`批量操作：在API返回中未找到主题 "${oldName}"，已跳过。`);
                                skippedCount++;
                                continue;
                            }
                            themeObject = await resolveFullTheme(themeObject);
                            if (themeObject.__baibaokuLazyTheme === true) {
                                console.error(`批量重命名：无法取回主题 "${oldName}" 的完整数据，为避免覆盖丢失真实数据，已跳过。`);
                                toastr.error(`主题 "${oldName}" 完整数据获取失败，已跳过以避免数据丢失。`);
                                skippedCount++;
                                continue;
                            }
                            const newName = renameLogic(oldName);
                            if (currentThemes.some(t => t.name === newName && t.name !== oldName)) {
                                console.warn(`批量操作：目标名称 "${newName}" 已存在，已跳过 "${oldName}"。`);
                                toastr.warning(`主题 "${newName}" 已存在，跳过重命名。`);
                                skippedCount++;
                                continue;
                            }
                            if (newName !== oldName) {
                                const newThemeObject = { ...themeObject, name: newName };
                                await saveTheme(newThemeObject);
                                await deleteTheme(oldName);
                                manualUpdateOriginalSelect('rename', oldName, newName);
                                syncNativeThemeCache(oldName, newThemeObject);
                                reapplyIfActiveThemeChanged(oldName, newName);
                                await migrateThemeIdentity(oldName, newName);
                            }
                            successCount++;
                        } catch (error) {
                            console.error(`批量重命名主题 "${oldName}" 时失败:`, error);
                            toastr.error(`处理主题 "${oldName}" 时失败: ${error.message}`);
                            errorCount++;
                        }
                    }
                    saveJSON(FAVORITES_KEY, favorites);
                    saveJSON(THEME_BACKGROUND_BINDINGS_KEY, themeBackgroundBindings);

                    hideLoader();
                    selectedForBatch.clear();

                    let summary = `批量操作完成！成功 ${successCount} 个`;
                    if (errorCount > 0) summary += `，失败 ${errorCount} 个`;
                    if (skippedCount > 0) summary += `，跳过 ${skippedCount} 个`;
                    summary += '。';
                    toastr.success(summary);

                    await buildThemeUI();
                }

                async function performBatchDelete() {
                    if (selectedForBatch.size === 0) { toastr.info('请先选择至少一个主题。'); return; }
                    if (!confirm(`确定要删除选中的 ${selectedForBatch.size} 个主题吗？`)) return;

                    showLoader();
                    for (const themeName of selectedForBatch) {
                        const isCurrentlyActive = originalSelect.value === themeName;
                        await deleteTheme(themeName);
                        manualUpdateOriginalSelect('delete', themeName);
                        syncNativeThemeCache(themeName, null);
                        await deleteThemePreviewImage(themeName);
                        if (themeBackgroundBindings[themeName]) {
                            delete themeBackgroundBindings[themeName];
                        }
                        if (isCurrentlyActive) {
                            const azureOption = findSelectOptionByValue(originalSelect, 'Azure');
                            const fallbackName = azureOption ? 'Azure' : (originalSelect.options[0]?.value || '');
                            await ensureNativeThemeFresh(fallbackName);
                            originalSelect.value = fallbackName;
                            originalSelect.dispatchEvent(new Event('change'));
                        }
                    }
                    saveJSON(THEME_BACKGROUND_BINDINGS_KEY, themeBackgroundBindings);

                    selectedForBatch.clear();
                    hideLoader();
                    toastr.success('批量删除完成！');

                    await buildThemeUI();
                }

                async function performBatchDissolve() {
                    if (selectedFoldersForBatch.size === 0) { toastr.info('请先选择至少一个文件夹。'); return; }
                    if (!confirm(`确定要解散选中的 ${selectedFoldersForBatch.size} 个文件夹吗？其中的所有主题将被移至“未分类”。`)) return;

                    showLoader();
                    let successCount = 0;
                    let errorCount = 0;
                    const themesToProcess = new Map();

                    selectedFoldersForBatch.forEach(folderName => {
                        allParsedThemes.forEach(theme => {
                            if (theme.tags.includes(folderName)) {
                                const baseName = themesToProcess.get(theme.value) ?? theme.value;
                                const newName = removeTagFromThemeName(baseName, folderName);
                                themesToProcess.set(theme.value, newName);
                            }
                        });
                    });

                    const currentThemesForOp = (typeof window.baibaokuHydrateTheme === 'function') ? [] : await getAllThemesFromAPI();
                    const activeNamesSet = new Set(Array.from(originalSelect.options).map(o => o.value).filter(Boolean));
                    for (const [oldName, newName] of themesToProcess.entries()) {
                        try {
                            if (newName === oldName) continue;
                            if (activeNamesSet.has(newName)) {
                                toastr.warning(`目标主题名 "${newName}" 已存在，已跳过 "${oldName}" 以防覆盖丢失。`);
                                errorCount++;
                                continue;
                            }
                            let themeObject = (typeof window.baibaokuHydrateTheme === 'function') ? (await fetchFullThemeFromServer(oldName)) : currentThemesForOp.find(t => t.name === oldName);
                            if (themeObject) {
                                themeObject = await resolveFullTheme(themeObject);
                                if (themeObject.__baibaokuLazyTheme === true) {
                                    console.error(`解散文件夹：无法取回主题 "${oldName}" 的完整数据，为避免覆盖丢失真实数据，已跳过。`);
                                    toastr.error(`主题 "${oldName}" 完整数据获取失败，已跳过以避免数据丢失。`);
                                    errorCount++;
                                    continue;
                                }
                                const newThemeObject = { ...themeObject, name: newName };
                                await saveTheme(newThemeObject);
                                await deleteTheme(oldName);
                                manualUpdateOriginalSelect('rename', oldName, newName);
                                syncNativeThemeCache(oldName, newThemeObject);
                                reapplyIfActiveThemeChanged(oldName, newName);
                                await migrateThemeIdentity(oldName, newName);
                                activeNamesSet.delete(oldName);
                                activeNamesSet.add(newName);
                                successCount++;
                            }
                        } catch(error) {
                            console.error(`解散文件夹时处理主题 "${oldName}" 失败:`, error);
                            errorCount++;
                        }
                    }
                    selectedFoldersForBatch.forEach(folderName => migrateFolderIdentity(folderName, null));

                    hideLoader();
                    selectedFoldersForBatch.clear();
                    toastr.success(`批量解散完成！成功处理 ${successCount} 个主题，失败 ${errorCount} 个。`);

                    buildThemeUI();
                }


                // ===============================================
                // =========== 事件监听器 (EVENT LISTENERS) ===========
                // ===============================================

                // VVVVVVVVVVVV 新增代码 VVVVVVVVVVVV -->

                // ---------- 导入/导出插件配置 ----------

                const settingsKeysToSync = [
                    FAVORITES_KEY,
                    COLLAPSE_KEY,
                    CATEGORY_ORDER_KEY,
                    COLLAPSED_FOLDERS_KEY,
                    RANDOM_CATEGORY_KEY,
                    DAY_NIGHT_PROFILES_KEY,
                    ACTIVE_DAY_NIGHT_PROFILE_KEY,
                    THEME_BACKGROUND_BINDINGS_KEY,
                    CHARACTER_THEME_BINDINGS_KEY,
                    THEME_VIEW_MODE_KEY,
                    THEME_GALLERY_FILTER_KEY,
                    THEME_GALLERY_PAGE_SIZE_KEY,
                    AUTO_CAPTURE_PREVIEW_KEY,
                    THEME_GROUP_MODE_KEY,
                    THEME_COLOR_GRANULARITY_KEY,
                    THEME_GALLERY_COLOR_FILTER_KEY,
                    OPAQUE_PANELS_KEY,
                    CHAT_FONT_LOCK_ENABLED_KEY,
                    CHAT_FONT_BASE_PX_KEY,
                    CHAT_FONT_AUTO_COMP_KEY,
                    CHAT_FONT_LINE_HEIGHT_KEY,
                    CHAT_FONT_THEME_OFFSETS_KEY,
                ];

                async function exportSettings() {
                    if (typeof showLoader === 'function') showLoader();
                    try {
                        const settingsToExport = {};
                        settingsKeysToSync.forEach(key => {
                            const lsVal = localStorage.getItem(key);
                            if (lsVal !== null) {
                                settingsToExport[key] = lsVal;
                            } else if (Object.prototype.hasOwnProperty.call(serverStore, key)) {
                                settingsToExport[key] = key === COLLAPSE_KEY
                                    ? (serverStore[key] ? 'true' : 'false')
                                    : JSON.stringify(serverStore[key]);
                            }
                        });

                        // 一键合并打包全部 IndexedDB 预览缩略图 + 离线配色摘要，无需二次导出！
                        const previewImagesMap = {};
                        try {
                            const db = await openPreviewDB();
                            const entries = await new Promise((resolve, reject) => {
                                const tx = db.transaction(PREVIEW_STORE_NAME, 'readonly');
                                const store = tx.objectStore(PREVIEW_STORE_NAME);
                                const list = [];
                                const req = store.openCursor();
                                req.onsuccess = (e) => {
                                    const cursor = e.target.result;
                                    if (cursor) {
                                        list.push({ key: String(cursor.key), blob: cursor.value });
                                        cursor.continue();
                                    } else {
                                        resolve(list);
                                    }
                                };
                                req.onerror = () => reject(req.error);
                            });
                            for (const { key, blob } of entries) {
                                if (key && blob) {
                                    previewImagesMap[key] = await blobToDataUrl(blob);
                                }
                            }
                        } catch (dbErr) {
                            console.warn('[Theme Manager] 导出配置时读取预览图库异常:', dbErr);
                        }

                        const previewCount = Object.keys(previewImagesMap).length;
                        if (previewCount > 0) {
                            settingsToExport.__previewImagesBackupV1 = previewImagesMap;
                        }
                        if (persistedPaletteSummaries && Object.keys(persistedPaletteSummaries).length > 0) {
                            settingsToExport.__paletteSummariesV2 = persistedPaletteSummaries;
                        }
                        if (themeColorCache && Object.keys(themeColorCache).length > 0) {
                            settingsToExport.__themeColorsV1 = themeColorCache;
                        }

                        const blob = new Blob([JSON.stringify(settingsToExport)], { type: 'application/json' });
                        const url = URL.createObjectURL(blob);
                        const a = document.createElement('a');
                        a.href = url;
                        a.download = 'theme_manager_config.json';
                        document.body.appendChild(a);
                        a.click();
                        document.body.removeChild(a);
                        URL.revokeObjectURL(url);
                        toastr.success(previewCount > 0
                            ? `配置与 ${previewCount} 张预览缩略图已一键合并导出！`
                            : '配置已成功导出！');
                    } catch (err) {
                        console.error('[Theme Manager] 导出配置失败:', err);
                        toastr.error(`导出配置失败：${err.message}`);
                    } finally {
                        if (typeof hideLoader === 'function') hideLoader();
                    }
                }

                async function importSettings(event) {
                    const file = event.target.files[0];
                    if (!file) return;

                    const userConfirmed = confirm(
                        '导入配置前请确认：\n\n' +
                        '此操作将恢复备份文件中的插件设置（收藏夹、分组顺序、背景与角色绑定）以及合并在内的全部主题预览缩略图。\n\n' +
                        '是否继续导入？'
                    );

                    if (!userConfirmed) {
                        event.target.value = '';
                        return;
                    }

                    if (typeof showLoader === 'function') showLoader();
                    let importedPreviewCount = 0;
                    try {
                        const content = await file.text();
                        const settingsToImport = JSON.parse(content);

                        let importCount = 0;
                        for (const key in settingsToImport) {
                            if (!settingsKeysToSync.includes(key)) continue;
                            const rawValue = typeof settingsToImport[key] === 'string'
                                ? settingsToImport[key]
                                : JSON.stringify(settingsToImport[key]);
                            localStorage.setItem(key, rawValue);
                            if (key === COLLAPSE_KEY) {
                                serverStore[key] = rawValue !== 'false';
                            } else {
                                try {
                                    serverStore[key] = JSON.parse(rawValue);
                                } catch (_err) {
                                    continue;
                                }
                            }
                            importCount++;
                        }
                        if (importCount > 0) {
                            saveSettingsDebounced();
                        }

                        // 同时兼容新合一备份 (__previewImagesBackupV1) 与旧版独立预览图包 (images)
                        const bundledImages = (settingsToImport && typeof settingsToImport.__previewImagesBackupV1 === 'object' && settingsToImport.__previewImagesBackupV1)
                            || (settingsToImport && typeof settingsToImport.images === 'object' && settingsToImport.images)
                            || null;
                        if (bundledImages) {
                            for (const [themeName, dataUrl] of Object.entries(bundledImages)) {
                                if (!themeName || typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/')) continue;
                                let pBlob = await dataUrlToBlob(dataUrl);
                                if (pBlob.size > 48 * 1024) {
                                    pBlob = await compressImageBlob(pBlob, 440, 440, 0.78);
                                }
                                await saveThemePreviewImage(themeName, pBlob);
                                importedPreviewCount++;
                            }
                            await refreshPreviewImageKeysCache();
                        }

                        if (settingsToImport && typeof settingsToImport.__paletteSummariesV2 === 'object' && settingsToImport.__paletteSummariesV2) {
                            Object.assign(persistedPaletteSummaries, settingsToImport.__paletteSummariesV2);
                            try {
                                localStorage.setItem(PALETTE_SUMMARY_STORAGE_KEY, JSON.stringify(persistedPaletteSummaries));
                            } catch (_qe) { /* ignore quota */ }
                            resolvedThemePaletteCache.clear();
                        }
                        if (settingsToImport && typeof settingsToImport.__themeColorsV1 === 'object' && settingsToImport.__themeColorsV1) {
                            Object.assign(themeColorCache, settingsToImport.__themeColorsV1);
                            try {
                                localStorage.setItem(THEME_COLOR_CACHE_KEY, JSON.stringify(themeColorCache));
                            } catch (_ce) { /* ignore quota */ }
                        }

                        // 立即用导入的数据刷新内存状态并重绘界面，无需刷新页面即可生效
                        favorites = loadJSON(FAVORITES_KEY, []);
                        themeBackgroundBindings = loadJSON(THEME_BACKGROUND_BINDINGS_KEY, {});
                        randomCategory = loadJSON(RANDOM_CATEGORY_KEY, '');
                        themeViewMode = loadJSON(THEME_VIEW_MODE_KEY, 'folders') === 'gallery' ? 'gallery' : 'folders';
                        galleryCategoryFilter = loadJSON(THEME_GALLERY_FILTER_KEY, '__all__');
                        galleryPageSize = Number(loadJSON(THEME_GALLERY_PAGE_SIZE_KEY, 8));
                        if (!GALLERY_PAGE_SIZES.includes(galleryPageSize)) galleryPageSize = 8;
                        autoCapturePreview = loadJSON(AUTO_CAPTURE_PREVIEW_KEY, true) !== false;
                        themeGroupMode = loadJSON(THEME_GROUP_MODE_KEY, 'custom') === 'color' ? 'color' : 'custom';
                        colorGranularity = Number(loadJSON(THEME_COLOR_GRANULARITY_KEY, 12)) === 6 ? 6 : 12;
                        galleryColorFilter = loadJSON(THEME_GALLERY_COLOR_FILTER_KEY, '__all__');
                        opaquePanelsEnabled = loadJSON(OPAQUE_PANELS_KEY, true) !== false;
                        chatFontLockEnabled = loadJSON(CHAT_FONT_LOCK_ENABLED_KEY, true) !== false;
                        chatFontBasePx = Math.min(26, Math.max(11, Number(loadJSON(CHAT_FONT_BASE_PX_KEY, 15.5)) || 15.5));
                        chatFontAutoComp = loadJSON(CHAT_FONT_AUTO_COMP_KEY, true) !== false;
                        chatFontLineHeight = Math.min(2.2, Math.max(1.3, Number(loadJSON(CHAT_FONT_LINE_HEIGHT_KEY, 1.68)) || 1.68));
                        chatFontThemeOffsets = loadJSON(CHAT_FONT_THEME_OFFSETS_KEY, {}) || {};
                        injectAndSyncOpaquePanelShield(opaquePanelsEnabled);
                        fontCompRatioCache.clear();
                        syncChatBodyFontLock();
                        galleryPage = 1;
                        updateRandomButton();
                        updateThemeViewControls();
                        dayNightProfiles = normalizeDayNightProfiles(loadJSON(DAY_NIGHT_PROFILES_KEY, []));
                        activeDayNightProfileId = loadJSON(ACTIVE_DAY_NIGHT_PROFILE_KEY, '');
                        updateDayNightProfileButton();
                        recordCurrentSystemModeAsHandled();
                        await buildThemeUI();

                        const msgParts = [];
                        if (importCount > 0) msgParts.push(`${importCount} 条设置`);
                        if (importedPreviewCount > 0) msgParts.push(`${importedPreviewCount} 张预览缩略图`);
                        toastr.success(`成功恢复 ${msgParts.join(' 与 ') || '备份数据'}，已立即生效！`, '导入成功');

                    } catch (error) {
                        console.error('导入配置失败:', error);
                        toastr.error(`导入失败，文件可能已损坏或格式不正确。错误: ${error.message}`);
                    } finally {
                        if (typeof hideLoader === 'function') hideLoader();
                        event.target.value = ''; // 确保总是重置文件输入
                    }
                }

                managerPanel.querySelector('#tm-export-settings-btn').addEventListener('click', exportSettings);
                managerPanel.querySelector('#tm-import-settings-btn').addEventListener('click', () => settingsFileInput.click());
                settingsFileInput.addEventListener('change', importSettings);

                // ---------- 功能结束 ----------

                previewImageFileInput.addEventListener('change', async (event) => {
                    const file = event.target.files[0];
                    previewImageFileInput.value = '';
                    const themeNameForUpload = pendingPreviewThemeName;
                    pendingPreviewThemeName = null;
                    if (!file || !themeNameForUpload) return;

                    if (file.size > PREVIEW_MAX_BYTES * 2) {
                        toastr.error(`图片太大（超过 ${(PREVIEW_MAX_BYTES * 2) / 1024 / 1024}MB），请换一张小一点的图片。`);
                        return;
                    }

                    try {
                        const compressed = await compressImageBlob(file, 480, 360, 0.78);
                        await saveThemePreviewImage(themeNameForUpload, compressed);
                        await updatePreviewIndicatorsInPlace(themeNameForUpload, compressed);
                        if (typeof activePreviewDialogUpdater === 'function') {
                            await activePreviewDialogUpdater(themeNameForUpload);
                        }
                        const kb = Math.max(1, Math.round((compressed?.size || file.size) / 102.4) / 10);
                        toastr.success(`已设置主题 "${themeNameForUpload}" 的预览图（已自动压缩至 ${kb} KB）。`);
                    } catch (error) {
                        console.error('保存主题预览图失败:', error);
                        toastr.error('保存预览图失败，详情见控制台。');
                    }
                });

                previewBackupFileInput.addEventListener('change', async (event) => {
                    const file = event.target.files[0];
                    previewBackupFileInput.value = '';
                    if (!file) return;
                    await importPreviewImagesBackup(file);
                });

                // 顶部常驻「当前使用主题」状态栏事件绑定
                currentFavBtn.addEventListener('click', async () => {
                    await ensureThemeListInitialized();
                    const currentValue = getCurrentActiveThemeName();
                    if (!currentValue) {
                        toastr.info('当前未选择主题。');
                        return;
                    }
                    const nowFavorited = !favorites.includes(currentValue);
                    if (nowFavorited) {
                        favorites.push(currentValue);
                    } else {
                        favorites = favorites.filter(f => f !== currentValue);
                    }
                    saveJSON(FAVORITES_KEY, favorites);
                    toastr.success(nowFavorited ? `已收藏当前主题：${currentValue}` : `已取消收藏：${currentValue}`);
                    await buildThemeUI();
                });

                currentLinkBgBtn?.addEventListener('click', async () => {
                    const currentValue = getCurrentActiveThemeName();
                    if (!currentValue) {
                        toastr.info('当前未选择主题。');
                        return;
                    }
                    if (themeBackgroundBindings[currentValue]) {
                        await openBoundBgActionDialog(currentValue);
                    } else {
                        startBackgroundBindingForTheme(currentValue);
                    }
                });

                fontLockBtn?.addEventListener('click', async () => {
                    await openChatFontLockDialog();
                });

                opaqueShieldBtn?.addEventListener('click', () => {
                    opaquePanelsEnabled = !opaquePanelsEnabled;
                    saveJSON(OPAQUE_PANELS_KEY, opaquePanelsEnabled);
                    injectAndSyncOpaquePanelShield(opaquePanelsEnabled);
                    updateCurrentThemeBar();
                    toastr.info(opaquePanelsEnabled
                        ? '已开启「🛡️ 界面防透底」：设置抽屉、背景页与扩展菜单已垫上同色系不透明底色，不再透出主页文字。'
                        : '已关闭「🛡️ 界面防透底」：恢复主题原始面板透明度。');
                });

                groupModeBar?.addEventListener('click', async (event) => {
                    const modeBtn = event.target.closest('.tm-group-tab');
                    if (modeBtn) {
                        const nextGroupMode = modeBtn.dataset.groupMode === 'color' ? 'color' : 'custom';
                        if (themeGroupMode === nextGroupMode) return;
                        themeGroupMode = nextGroupMode;
                        if (themeGroupMode === 'color' && isReorderMode) {
                            isReorderMode = false;
                            managerPanel.classList.remove('reorder-mode');
                            reorderModeBtn.classList.remove('selected');
                            reorderModeBtn.textContent = '🔄 调整顺序';
                        }
                        galleryPage = 1;
                        saveJSON(THEME_GROUP_MODE_KEY, themeGroupMode);
                        updateThemeViewControls();
                        await buildThemeUI();
                        if (themeGroupMode === 'color') {
                            ensureAllThemeColorsClassified({ force: false });
                        }
                        return;
                    }
                    const granBtn = event.target.closest('.tm-gran-btn');
                    if (granBtn) {
                        const nextGran = Number(granBtn.dataset.colorGran) === 6 ? 6 : 12;
                        if (colorGranularity === nextGran) return;
                        colorGranularity = nextGran;
                        galleryColorFilter = '__all__';
                        galleryPage = 1;
                        saveJSON(THEME_COLOR_GRANULARITY_KEY, colorGranularity);
                        saveJSON(THEME_GALLERY_COLOR_FILTER_KEY, galleryColorFilter);
                        updateGroupModeBarUI();
                        await buildThemeUI();
                        return;
                    }
                });

                recalcColorsBtn?.addEventListener('click', async (event) => {
                    event.stopPropagation();
                    toastr.info('正在重新识别全部「主题 + 绑定背景图」的整体色系...');
                    await ensureAllThemeColorsClassified({ force: true });
                    toastr.success('全部主题整体色系已更新完成！');
                });

                currentLocateBtn.addEventListener('click', async () => {
                    await locateCurrentThemeInView();
                });

                currentPreviewBtn.addEventListener('click', async () => {
                    await openThemePreviewDialog(getCurrentActiveThemeName());
                });

                previewSettingsBtn.addEventListener('click', async () => {
                    await openPreviewSettingsDialog();
                });

                currentThemeTagsEl.addEventListener('click', async (event) => {
                    await ensureThemeListInitialized();
                    const chip = event.target.closest('.tm-current-tag-chip');
                    if (!chip) return;
                    const tag = chip.dataset.tag;
                    if (!tag) return;
                    if (themeViewMode === 'gallery') {
                        galleryCategoryFilter = tag;
                        galleryPage = 1;
                        saveJSON(THEME_GALLERY_FILTER_KEY, galleryCategoryFilter);
                        await redrawThemeGallery();
                    } else {
                        const categoryDiv = Array.from(contentWrapper.querySelectorAll('.theme-category'))
                            .find(div => div.dataset.categoryName === tag);
                        if (categoryDiv) {
                            const list = categoryDiv.querySelector('.theme-list');
                            if (list && list.style.display === 'none') {
                                list.style.display = 'block';
                                const collapsedFolders = loadJSON(COLLAPSED_FOLDERS_KEY, []).filter(n => n !== tag);
                                saveJSON(COLLAPSED_FOLDERS_KEY, collapsedFolders);
                            }
                            categoryDiv.scrollIntoView({ behavior: 'smooth', block: 'start' });
                        }
                    }
                });

                // ^^^^^^^^^^^^ 新增代码 ^^^^^^^^^^^^ -->

                header.addEventListener('click', (e) => {
                    if (e.target.closest('#native-buttons-container')) return;
                    setCollapsed(content.style.maxHeight !== '0px', true);
                });

                searchBox.addEventListener('input', (e) => {
                    const searchTerm = e.target.value.toLowerCase();

                    if (themeViewMode === 'gallery') {
                        galleryPage = 1;
                        clearTimeout(gallerySearchTimer);
                        gallerySearchTimer = setTimeout(() => redrawThemeGallery(), 180);
                        return;
                    }

                    const categories = managerPanel.querySelectorAll('.theme-category');
                    
                    if (searchTerm) {
                        categories.forEach(category => {
                            const list = category.querySelector('.theme-list');
                            if (list) list.style.display = 'none';
                        });
                    }

                    managerPanel.querySelectorAll('.theme-item').forEach(item => {
                        const isVisible = item.querySelector('.theme-item-name').textContent.toLowerCase().includes(searchTerm);
                        item.style.display = isVisible ? 'flex' : 'none';

                        if (isVisible && searchTerm) {
                            const parentCategory = item.closest('.theme-category');
                            if (parentCategory) {
                                const list = parentCategory.querySelector('.theme-list');
                                if (list) list.style.display = 'block';
                            }
                        }
                    });

                    if (!searchTerm) {
                        buildThemeUI();
                    }
                });

                const clearRandomClickTimer = () => {
                    if (randomClickTimer) clearTimeout(randomClickTimer);
                    randomClickTimer = null;
                };
                const scheduleRandomTheme = (delay = 240) => {
                    clearRandomClickTimer();
                    randomClickTimer = setTimeout(() => {
                        randomClickTimer = null;
                        applyRandomTheme();
                    }, delay);
                };

                randomBtn.addEventListener('click', event => {
                    // iOS 在 touchend 后还会补发 click；触摸逻辑已处理时不能再次随机。
                    if (Date.now() < suppressRandomClickUntil) {
                        event.preventDefault();
                        return;
                    }
                    scheduleRandomTheme();
                });

                randomBtn.addEventListener('dblclick', event => {
                    event.preventDefault();
                    if (Date.now() < suppressRandomClickUntil) return;
                    clearRandomClickTimer();
                    chooseRandomCategory();
                });

                let randomTouchStartX = 0;
                let randomTouchStartY = 0;
                let randomTouchMoved = false;
                randomBtn.addEventListener('touchstart', event => {
                    const t = event.touches && event.touches[0];
                    if (!t) return;
                    randomTouchStartX = t.clientX;
                    randomTouchStartY = t.clientY;
                    randomTouchMoved = false;
                }, { passive: true });
                randomBtn.addEventListener('touchmove', event => {
                    const t = event.touches && event.touches[0];
                    if (!t) return;
                    if (Math.hypot(t.clientX - randomTouchStartX, t.clientY - randomTouchStartY) > 7) {
                        randomTouchMoved = true;
                        clearRandomClickTimer();
                    }
                }, { passive: true });
                randomBtn.addEventListener('touchcancel', () => {
                    randomTouchMoved = true;
                    clearRandomClickTimer();
                }, { passive: true });
                randomBtn.addEventListener('touchend', event => {
                    // 若手指是在按钮上滑动滚屏，绝不拦截默认滚动，也绝不误触发随机切主题！
                    if (randomTouchMoved || Date.now() - lastPanelScrollAt < 250) {
                        randomTouchMoved = false;
                        suppressRandomClickUntil = Date.now() + 450;
                        clearRandomClickTimer();
                        return;
                    }
                    event.preventDefault();
                    const now = Date.now();
                    suppressRandomClickUntil = now + 720;
                    armUiActionCooldown(420);
                    if (now - lastRandomTouchAt <= 360) {
                        lastRandomTouchAt = 0;
                        clearRandomClickTimer();
                        chooseRandomCategory();
                    } else {
                        lastRandomTouchAt = now;
                        scheduleRandomTheme(360);
                    }
                }, { passive: false });
                updateRandomButton();
                dayNightProfileBtn.addEventListener('click', openDayNightProfileManager);
                updateDayNightProfileButton();
                queueMicrotask(() => onSystemThemeChanged());
                galleryToggleBtn.addEventListener('click', () => setThemeViewMode(themeViewMode === 'gallery' ? 'folders' : 'gallery'));
                updateThemeViewControls();
                
                reorderModeBtn.addEventListener('click', () => {
                    armUiActionCooldown(380);
                    isReorderMode = !isReorderMode;
                    managerPanel.classList.toggle('reorder-mode', isReorderMode);
                    reorderModeBtn.classList.toggle('selected', isReorderMode);
                    reorderModeBtn.textContent = isReorderMode ? '完成排序' : '🔄 调整顺序';
                    contentWrapper.querySelectorAll('.theme-category-title').forEach(titleEl => {
                        titleEl.draggable = Boolean(isReorderMode && titleEl.dataset.editableFolder === '1');
                    });
                    if (isReorderMode && isBatchEditMode) batchEditBtn.click();
                });

                batchEditBtn.addEventListener('click', () => {
                    isBatchEditMode = !isBatchEditMode;
                    managerPanel.classList.toggle('batch-edit-mode', isBatchEditMode);
                    batchActionsBar.style.display = isBatchEditMode ? 'flex' : 'none';
                    batchEditBtn.classList.toggle('selected', isBatchEditMode);
                    batchEditBtn.textContent = isBatchEditMode ? '退出批量编辑' : '🔧 批量编辑';
                    
                    if (isBatchEditMode && isReorderMode) reorderModeBtn.click();

                    if (!isBatchEditMode) {
                        selectedForBatch.clear();
                        selectedFoldersForBatch.clear();
                        managerPanel.querySelectorAll('.selected-for-batch').forEach(item => item.classList.remove('selected-for-batch'));
                        managerPanel.querySelectorAll('.theme-category-title.selected-for-batch').forEach(item => item.classList.remove('selected-for-batch'));
                        managerPanel.querySelectorAll('.folder-select-checkbox:checked').forEach(cb => cb.checked = false);
                    }
                });
                
                expandAllBtn.addEventListener('click', () => {
                    saveJSON(COLLAPSED_FOLDERS_KEY, []);
                    buildThemeUI();
                });

                collapseAllBtn.addEventListener('click', () => {
                    const allFolderNames = Array.from(contentWrapper.querySelectorAll('.theme-category'))
                        .map(div => div.dataset.categoryName)
                        .filter(name => name);
                    saveJSON(COLLAPSED_FOLDERS_KEY, allFolderNames);
                    buildThemeUI();
                });

                fileInput.addEventListener('change', async (event) => {
                    const files = Array.from(event.target.files || []);
                    if (!files.length) return;

                    let successCount = 0;
                    let errorCount = 0;
                    const BATCH_SAVE_CONCURRENCY = 4;

                    for (let i = 0; i < files.length; i += BATCH_SAVE_CONCURRENCY) {
                        const chunk = files.slice(i, i + BATCH_SAVE_CONCURRENCY);
                        await Promise.all(chunk.map(async (file) => {
                            try {
                                const fileContent = await file.text();
                                const themeObject = JSON.parse(fileContent);

                                if (themeObject && themeObject.name && typeof themeObject.main_text_color !== 'undefined') {
                                    const importedSummary = summarizeThemeColorsOnly(themeObject);
                                    if (importedSummary) {
                                        persistedPaletteSummaries[themeObject.name] = importedSummary;
                                        queueSavePaletteSummaries();
                                    }
                                    await saveTheme(themeObject);
                                    manualUpdateOriginalSelect('add', null, themeObject.name);
                                    syncNativeThemeCache(null, themeObject);
                                    if (ephemeralServerThemesMap.size > 0) {
                                        ephemeralServerThemesMap.set(themeObject.name, themeObject);
                                    }
                                    classifySingleThemeColor(themeObject.name, { force: true }).catch(() => {});
                                    successCount++;
                                } else {
                                    console.warn(`文件 "${file.name}" 不是一个有效的主题文件，已跳过。`);
                                    errorCount++;
                                }
                            } catch (err) {
                                console.error(`处理文件 "${file.name}" 时出错:`, err);
                                errorCount++;
                            }
                        }));
                    }

                    knownSelectThemeNames = new Set(Array.from(originalSelect.options).map(o => o.value).filter(Boolean));
                    await buildThemeUI();
                    toastr.success(`批量导入完成！成功 ${successCount} 个${errorCount > 0 ? `，失败 ${errorCount} 个` : ''}（无需刷新网页，直接点击即可使用）！`);
                    event.target.value = '';
                });

                batchImportBtn.addEventListener('click', () => {
                    fileInput.click();
                });
                
                document.querySelector('#batch-add-tag-btn').addEventListener('click', async () => {
                    if (selectedForBatch.size === 0) { toastr.info('请先选择至少一个主题。'); return; }
                    const newTag = prompt('请输入要添加的新标签（文件夹名）：');
                    if (newTag && newTag.trim()) {
                        const cleanTag = sanitizeTagText(newTag);
                        if (!cleanTag) {
                            toastr.error('标签名包含非法字符且过滤后为空，操作已取消。');
                            return;
                        }
                        await performBatchRename(oldName => addTagToThemeName(oldName, cleanTag));
                    }
                });
                
                document.querySelector('#batch-move-tag-btn').addEventListener('click', async () => {
                    armUiActionCooldown(400);
                    if (selectedForBatch.size === 0) { toastr.info('请先选择至少一个主题。'); return; }
                    await openMoveThemesToCategoryDialog([...selectedForBatch]);
                });

                document.querySelector('#batch-delete-tag-btn').addEventListener('click', async () => {
                    if (selectedForBatch.size === 0) { toastr.info('请先选择至少一个主题。'); return; }
                    const tagToRemove = prompt('请输入要移除的标签（等同于将所选美化从以该标签命名的文件夹移出）：');
                    if (tagToRemove && tagToRemove.trim()) {
                        await performBatchRename(oldName => removeTagFromThemeName(oldName, tagToRemove));
                    }
                });
                document.querySelector('#batch-delete-btn').addEventListener('click', performBatchDelete);
                document.querySelector('#batch-dissolve-btn').addEventListener('click', performBatchDissolve);

                contentWrapper.addEventListener('click', async (event) => {
                    const target = event.target;
                    const galleryTag = target.closest('.theme-gallery-tag');
                    if (galleryTag) {
                        const nextFilter = galleryTag.dataset.galleryFilter || '__all__';
                        if (themeGroupMode === 'color') {
                            galleryColorFilter = nextFilter;
                            saveJSON(THEME_GALLERY_COLOR_FILTER_KEY, galleryColorFilter);
                        } else {
                            galleryCategoryFilter = nextFilter;
                            saveJSON(THEME_GALLERY_FILTER_KEY, galleryCategoryFilter);
                        }
                        galleryPage = 1;
                        await redrawThemeGallery();
                        return;
                    }
                    const galleryPageButton = target.closest('.theme-gallery-page-btn');
                    if (galleryPageButton && !galleryPageButton.disabled) {
                        galleryPage = Number(galleryPageButton.dataset.galleryPage) || 1;
                        await redrawThemeGallery();
                        return;
                    }
                    const button = target.closest('button');
                    const themeItem = target.closest('.theme-item');
                    const categoryTitle = target.closest('.theme-category-title');
                    const folderCheckbox = target.closest('.folder-select-checkbox');

                    if (isBatchEditMode && folderCheckbox) {
                        event.stopPropagation();
                        
                        const titleElement = folderCheckbox.closest('.theme-category-title');
                        const categoryName = titleElement.parentElement.dataset.categoryName;
                        
                        if (folderCheckbox.checked) {
                            selectedFoldersForBatch.add(categoryName);
                            titleElement.classList.add('selected-for-batch');
                        } else {
                            selectedFoldersForBatch.delete(categoryName);
                            titleElement.classList.remove('selected-for-batch');
                        }
                        return;
                    }

                    if (categoryTitle) {
                        event.stopPropagation();
                        armUiActionCooldown(400);
                        if (button && button.classList.contains('rename-folder-btn')) {
                            event.stopPropagation();
                            const categoryDiv = categoryTitle.closest('.theme-category');
                            const oldFolderName = categoryDiv.dataset.categoryName;
                            const rawNewFolderName = prompt('请输入新的文件夹名称:', oldFolderName);

                            if (rawNewFolderName && rawNewFolderName.trim()) {
                                const cleanNewFolder = sanitizeTagText(rawNewFolderName);
                                if (!cleanNewFolder) {
                                    toastr.error('文件夹名称不能包含特殊括号或非法字符。');
                                    return;
                                }
                                if (cleanNewFolder === oldFolderName) return;

                                showLoader();
                                const currentThemesForOp = (typeof window.baibaokuHydrateTheme === 'function') ? [] : await getAllThemesFromAPI();
                                const themesToRename = allParsedThemes.filter(t => t.tags.includes(oldFolderName));
                                const activeNamesSet = new Set(Array.from(originalSelect.options).map(o => o.value).filter(Boolean));
                                for (const theme of themesToRename) {
                                    const oldName = theme.value;
                                    const newName = replaceTagInThemeName(oldName, oldFolderName, cleanNewFolder);
                                    if (newName === oldName) continue;
                                    if (activeNamesSet.has(newName)) {
                                        toastr.warning(`目标主题 "${newName}" 已存在，跳过重命名 "${oldName}" 以防覆盖丢失。`);
                                        continue;
                                    }
                                    let themeObject = (typeof window.baibaokuHydrateTheme === 'function') ? (await fetchFullThemeFromServer(oldName)) : currentThemesForOp.find(t => t.name === oldName);
                                    if (themeObject) {
                                        themeObject = await resolveFullTheme(themeObject);
                                        if (themeObject.__baibaokuLazyTheme === true) {
                                            console.error(`重命名文件夹：无法取回主题 "${oldName}" 的完整数据，为避免覆盖丢失真实数据，已跳过。`);
                                            toastr.error(`主题 "${oldName}" 完整数据获取失败，已跳过以避免数据丢失。`);
                                            continue;
                                        }
                                        const newThemeObject = { ...themeObject, name: newName };
                                        await saveTheme(newThemeObject);
                                        await deleteTheme(oldName);
                                        manualUpdateOriginalSelect('rename', oldName, newName);
                                        syncNativeThemeCache(oldName, newThemeObject);
                                        reapplyIfActiveThemeChanged(oldName, newName);
                                        await migrateThemeIdentity(oldName, newName);
                                        activeNamesSet.delete(oldName);
                                        activeNamesSet.add(newName);
                                    }
                                }
                                migrateFolderIdentity(oldFolderName, cleanNewFolder);
                                hideLoader();
                                toastr.success(`文件夹 "${oldFolderName}" 已重命名为 "${cleanNewFolder}"（预览图与所有绑定已同步更新）`);
                                await buildThemeUI();
                            }
                            return;
                        }
                        
                        if (button && button.classList.contains('move-folder-up-btn')) {
                            event.stopPropagation();
                            const currentCategory = categoryTitle.parentElement;
                            const prevCategory = currentCategory.previousElementSibling;
                            if (prevCategory && prevCategory.dataset.categoryName !== '⭐ 收藏夹') {
                                contentWrapper.insertBefore(currentCategory, prevCategory);
                                saveCategoryOrder();
                            }
                            return;
                        }
                        
                        if (button && button.classList.contains('move-folder-down-btn')) {
                            event.stopPropagation();
                            const currentCategory = categoryTitle.parentElement;
                            const nextCategory = currentCategory.nextElementSibling;
                            if (nextCategory && nextCategory.dataset.categoryName !== '未分类') {
                                contentWrapper.insertBefore(nextCategory, currentCategory);
                                saveCategoryOrder();
                            }
                            return;
                        }

                        if (button && button.classList.contains('dissolve-folder-btn')) {
                            event.stopPropagation();
                            const categoryName = categoryTitle.closest('.theme-category').dataset.categoryName;
                            if (!confirm(`确定要解散文件夹 "${categoryName}" 吗？`)) return;
                            
                            showLoader();
                            const currentThemesForOp = (typeof window.baibaokuHydrateTheme === 'function') ? [] : await getAllThemesFromAPI();
                            const themesToUpdate = allParsedThemes.filter(t => t.tags.includes(categoryName)).map(t => t.value);
                            const activeNamesSet = new Set(Array.from(originalSelect.options).map(o => o.value).filter(Boolean));
                            for (const oldName of themesToUpdate) {
                                const newName = removeTagFromThemeName(oldName, categoryName);
                                if (newName === oldName) continue;
                                if (activeNamesSet.has(newName)) {
                                    toastr.warning(`目标主题 "${newName}" 已存在，跳过 "${oldName}" 以防覆盖丢失。`);
                                    continue;
                                }
                                let themeObject = (typeof window.baibaokuHydrateTheme === 'function') ? (await fetchFullThemeFromServer(oldName)) : currentThemesForOp.find(t => t.name === oldName);
                                if (!themeObject) continue;
                                themeObject = await resolveFullTheme(themeObject);
                                if (themeObject.__baibaokuLazyTheme === true) {
                                    console.error(`解散文件夹：无法取回主题 "${oldName}" 的完整数据，为避免覆盖丢失真实数据，已跳过。`);
                                    toastr.error(`主题 "${oldName}" 完整数据获取失败，已跳过以避免数据丢失。`);
                                    continue;
                                }
                                const newThemeObject = { ...themeObject, name: newName };
                                await saveTheme(newThemeObject);
                                await deleteTheme(oldName);
                                manualUpdateOriginalSelect('rename', oldName, newName);
                                syncNativeThemeCache(oldName, newThemeObject);
                                reapplyIfActiveThemeChanged(oldName, newName);
                                await migrateThemeIdentity(oldName, newName);
                                activeNamesSet.delete(oldName);
                                activeNamesSet.add(newName);
                            }
                            migrateFolderIdentity(categoryName, null);
                            hideLoader();
                            toastr.success(`文件夹 "${categoryName}" 已解散（预览图与所有绑定已同步保留）！`);
                            await buildThemeUI();
                        } else {
                            if (isReorderMode) return;
                            const list = categoryTitle.nextElementSibling;
                            if (list) {
                                const isHidden = list.style.display === 'none';
                                list.style.display = isHidden ? 'block' : 'none';
                                
                                const categoryName = categoryTitle.parentElement.dataset.categoryName;
                                let collapsedFolders = loadJSON(COLLAPSED_FOLDERS_KEY, []);
                                if (!isHidden) {
                                    if (!collapsedFolders.includes(categoryName)) {
                                        collapsedFolders.push(categoryName);
                                    }
                                } else {
                                    collapsedFolders = collapsedFolders.filter(name => name !== categoryName);
                                }
                                saveJSON(COLLAPSED_FOLDERS_KEY, collapsedFolders);
                            }
                        }
                        return;
                    }

                    if (!themeItem) return;
                    const themeName = themeItem.dataset.value;

                    if (isBatchEditMode) {
                        if (Date.now() - lastPanelScrollAt < 220 || activeTouchGesture.moved || (Date.now() - lastEndedTouch.endedAt < 500 && lastEndedTouch.moved)) {
                            return;
                        }
                        if (selectedForBatch.has(themeName)) {
                            selectedForBatch.delete(themeName);
                            themeItem.classList.remove('selected-for-batch');
                        } else {
                            selectedForBatch.add(themeName);
                            themeItem.classList.add('selected-for-batch');
                        }
                    } else {
                        const categoryName = themeItem.closest('.theme-category')?.dataset.categoryName;

                        if (button && button.classList.contains('link-bg-btn')) {
                            event.stopPropagation();
                            const inGalleryCard = themeItem.classList.contains('theme-gallery-card');
                            if (inGalleryCard && themeBackgroundBindings[themeName]) {
                                await openBoundBgActionDialog(themeName);
                            } else {
                                startBackgroundBindingForTheme(themeName);
                            }
                            return;
                        }

                        if (button && button.classList.contains('unbind-bg-btn')) {
                            event.stopPropagation();
                            await unbindBackgroundForTheme(themeName);
                            return;
                        }

                        if (button && button.classList.contains('preview-btn')) {
                            event.stopPropagation();
                            await openThemePreviewDialog(themeName);
                            return;
                        }

                        if (button && button.classList.contains('favorite-btn')) {
                            event.stopPropagation();
                            if (favorites.includes(themeName)) {
                                favorites = favorites.filter(f => f !== themeName);
                                button.textContent = '☆';
                            } else {
                                favorites.push(themeName);
                                button.textContent = '★';
                            }
                            saveJSON(FAVORITES_KEY, favorites);
                            await buildThemeUI();
                        }
                        else if (button && button.classList.contains('move-category-btn')) {
                            event.stopPropagation();
                            armUiActionCooldown(420);
                            await openMoveThemesToCategoryDialog([themeName]);
                            return;
                        }
                        else if (button && button.classList.contains('rename-btn')) {
                            event.stopPropagation();
                            armUiActionCooldown(420);
                            const oldName = themeName;
                            const rawNewName = prompt(`请输入新名称（保留 [标签] 可维持对应文件夹分类）：`, oldName);
                            const newName = rawNewName ? rawNewName.trim() : '';
                            if (newName && newName !== oldName) {
                                if (findSelectOptionByValue(originalSelect, newName)) {
                                    toastr.warning(`已存在同名主题 "${newName}"，请换一个名称！`);
                                    return;
                                }
                                markRecentlyDeleted(recentlyDeletedThemes, oldName);
                                manualUpdateOriginalSelect('rename', oldName, newName);
                                renameSessionLiveThemeKey(oldName, newName);
                                reapplyIfActiveThemeChanged(oldName, newName);
                                await migrateThemeIdentity(oldName, newName);
                                knownSelectThemeNames = new Set(Array.from(originalSelect.options).map(o => o.value).filter(Boolean));
                                await buildThemeUI();
                                toastr.success(`⚡ 已重命名为 "${newName}"（预览图与所有绑定已同步更新）`);
                                enqueueBackgroundServerRenames([{ oldName, newName }]);
                            }
                        }
                        else if (button && button.classList.contains('delete-btn')) {
                            event.stopPropagation();
                            armUiActionCooldown(420);
                            if (confirm(`确定要删除主题 "${themeItem.querySelector('.theme-item-name').textContent}" 吗？`)) {
                                const isCurrentlyActive = originalSelect.value === themeName;
                                await deleteTheme(themeName);
                                manualUpdateOriginalSelect('delete', themeName);
                                syncNativeThemeCache(themeName, null);
                                await deleteThemePreviewImage(themeName);

                                if (themeBackgroundBindings[themeName]) {
                                    delete themeBackgroundBindings[themeName];
                                    saveJSON(THEME_BACKGROUND_BINDINGS_KEY, themeBackgroundBindings);
                                }

                                if (isCurrentlyActive) {
                                    const azureOption = findSelectOptionByValue(originalSelect, 'Azure');
                                    const fallbackName = azureOption ? 'Azure' : (originalSelect.options[0]?.value || '');
                                    await ensureNativeThemeFresh(fallbackName);
                                    originalSelect.value = fallbackName;
                                    originalSelect.dispatchEvent(new Event('change'));
                                }
                                await buildThemeUI();
                            }
                        } else {
                            // 核心防误触守卫：点按钮缝隙、点第二行空白、手指滑动滚屏、刚点完分组标题或上方功能键时，一律禁止误切主题！
                            if (button || shouldBlockThemeSwitchOnClick(themeItem, target)) {
                                return;
                            }
                            await ensureNativeThemeFresh(themeName);
                            originalSelect.value = themeName;
                            originalSelect.dispatchEvent(new Event('change'));
                        }
                    }
                });

                let lastHandledThemeChange = { name: '', at: 0 };
                function onActiveThemeChanged() {
                    const activeNow = getCurrentActiveThemeName();
                    if (activeNow && sessionLiveThemes.has(activeNow) && typeof window.baibaokuHydrateTheme !== 'function') {
                        applySessionLiveThemeToTavern(activeNow).catch(() => {});
                    }
                    recordCurrentSystemModeAsHandled();
                    recordCurrentActiveThemePaletteFromMemory();
                    if (opaquePanelsEnabled) {
                        injectAndSyncOpaquePanelShield(true);
                        setTimeout(() => { if (opaquePanelsEnabled) injectAndSyncOpaquePanelShield(true); }, 260);
                        setTimeout(() => { if (opaquePanelsEnabled) injectAndSyncOpaquePanelShield(true); }, 900);
                    }
                    if (chatFontLockEnabled) {
                        fontCompRatioCache.clear();
                        syncChatBodyFontLock();
                        setTimeout(() => { if (chatFontLockEnabled) { fontCompRatioCache.clear(); syncChatBodyFontLock(); } }, 320);
                        setTimeout(() => { if (chatFontLockEnabled) { fontCompRatioCache.clear(); syncChatBodyFontLock(); } }, 1250);
                    }
                    updateActiveState();
                    const newThemeName = getCurrentActiveThemeName();
                    const now = Date.now();
                    if (newThemeName && (lastHandledThemeChange.name !== newThemeName || now - lastHandledThemeChange.at > 120)) {
                        lastHandledThemeChange = { name: newThemeName, at: now };
                        const boundBg = themeBackgroundBindings[newThemeName];
                        if (boundBg) {
                            const bgElement = findBoundBackgroundElementWithAutoHeal(boundBg);
                            if (bgElement) {
                                bgElement.click();
                            }
                        }
                        scheduleAutoCaptureForActiveTheme(newThemeName, 1800);
                    }
                }

                originalSelect.addEventListener('change', onActiveThemeChanged);
                if (typeof window.jQuery === 'function') {
                    window.jQuery(originalSelect).on('change.themeManagerSync', onActiveThemeChanged);
                }

                updateButton.addEventListener('click', () => {
                    resolvedThemePaletteCache.clear();
                    setTimeout(() => {
                        if (themeViewMode === 'gallery') redrawThemeGallery();
                    }, 400);
                });

                let knownSelectThemeNames = new Set(Array.from(originalSelect.options).map(o => o.value).filter(Boolean));
                let selectObserverTimer = null;
                const observer = new MutationObserver(() => {
                    if (selectObserverTimer) clearTimeout(selectObserverTimer);
                    selectObserverTimer = setTimeout(async () => {
                        selectObserverTimer = null;
                        const currentNames = new Set(Array.from(originalSelect.options).map(o => o.value).filter(Boolean));
                        if (knownSelectThemeNames.size > 0 && currentNames.size > 0) {
                            const removed = [...knownSelectThemeNames].filter(n => !currentNames.has(n) && !recentlyDeletedThemes.has(n));
                            const added = [...currentNames].filter(n => !knownSelectThemeNames.has(n));
                            if (removed.length === 1 && added.length === 1) {
                                await migrateThemeIdentity(removed[0], added[0]);
                            }
                        }
                        knownSelectThemeNames = currentNames;
                        updateCurrentThemeBar();
                        if (hasInitializedThemeList) {
                            await buildThemeUI();
                        }
                    }, 300);
                });

                contentWrapper.addEventListener('change', async event => {
                    const pageSizeSelect = event.target.closest('.theme-gallery-page-size');
                    if (!pageSizeSelect) return;
                    const nextPageSize = Number(pageSizeSelect.value);
                    if (!GALLERY_PAGE_SIZES.includes(nextPageSize)) return;
                    galleryPageSize = nextPageSize;
                    galleryPage = 1;
                    saveJSON(THEME_GALLERY_PAGE_SIZE_KEY, galleryPageSize);
                    await redrawThemeGallery();
                });
                observer.observe(originalSelect, { childList: true, subtree: true, characterData: true });

                const bgMenuContent = document.getElementById('bg_menu_content');
                const bgCustomContent = document.getElementById('bg_custom_content');
                
                const bgObserverCallback = async (e) => {
                    if (!isBindingMode) return;

                    e.preventDefault();
                    e.stopPropagation();

                    const bgElement = e.target.closest('.bg_example');
                    if (!bgElement) return;

                    const bgFileName = bgElement.getAttribute('bgfile');
                    const justBoundTheme = themeNameToBind;
                    themeBackgroundBindings[justBoundTheme] = bgFileName;
                    saveJSON(THEME_BACKGROUND_BINDINGS_KEY, themeBackgroundBindings);
                    resolvedThemePaletteCache.delete(`${justBoundTheme}::`);
                    await classifySingleThemeColor(justBoundTheme, { force: true });

                    toastr.success(`背景「${bgFileName}」已绑定到主题，色系与预览已自动同步！`);

                    isBindingMode = false;
                    themeNameToBind = null;
                    
                    // 尝试点击新版按钮，如果不存在，则点击旧版按钮
                    const toggleButton = document.querySelector('#backgrounds-drawer-toggle') || document.querySelector('#logo_block .drawer-toggle');
                    if (toggleButton) {
                        toggleButton.click();
                    }

                    setTimeout(() => {
                        const userSettingsPanel = document.querySelector('#user-settings-block');
                        if (userSettingsPanel && userSettingsPanel.classList.contains('closedDrawer')) {
                            document.querySelector('#user-settings-button .drawer-toggle').click();
                        }
                    }, 150);

                    await buildThemeUI();
                };

                if (bgMenuContent) bgMenuContent.addEventListener('click', bgObserverCallback, true);
                if (bgCustomContent) bgCustomContent.addEventListener('click', bgObserverCallback, true);

                // ==========================================================
                // ========= 新增功能：角色卡绑定美化 (Character Theme Binding) =========
                // ==========================================================

                // 绑定主题按钮的点击事件
                document.body.addEventListener('click', async (event) => {
                    if (event.target.id !== 'link-theme-btn') return;

                    const chid = document.querySelector('#rm_ch_create_block #avatar_url_pole')?.value;
                    if (!chid) {
                        toastr.warning('请先选择一个角色。');
                        return;
                    }

                    let bindings = loadJSON(CHARACTER_THEME_BINDINGS_KEY, {});
                    const currentBinding = bindings[chid] || '';
                    let selectedValue = currentBinding;

                    const popupContent = document.createElement('div');
                    popupContent.innerHTML = `<h4>为角色绑定美化</h4><p>选择一个美化主题，在下次加载此角色时将自动应用。</p>`;

                    const picker = createThemeBindingPicker(currentBinding, value => {
                        selectedValue = value;
                    });
                    popupContent.appendChild(picker);
                    
                    await callGenericPopup(popupContent, 'confirm', null, {
                        okButton: '保存',
                        cancelButton: '取消',
                        wide: true,
                        large: true,
                        allowVerticalScrolling: true,
                        onOpen: (popup) => {
                            const dialogElement = popup.dlg;
                            const okButton = dialogElement.querySelector('.popup-button-ok');
                            const cancelButton = dialogElement.querySelector('.popup-button-cancel');

                            dialogElement.querySelector('.theme-binding-search')?.focus();

                            okButton.addEventListener('click', (e) => {
                                e.preventDefault();
                                const newBinding = selectedValue;
                                if (newBinding) {
                                    bindings[chid] = newBinding;
                                    toastr.success(`已将角色绑定到美化：<b>${newBinding}</b>`, '', { escapeHtml: false });
                                } else {
                                    delete bindings[chid];
                                    toastr.info('已取消此角色的美化绑定。');
                                }
                                saveJSON(CHARACTER_THEME_BINDINGS_KEY, bindings);
                                cancelButton.click();
                            });
                        }
                    });
                });

                // 监听角色卡片的点击事件以自动应用美化
                document.getElementById('right-nav-panel').addEventListener('click', (event) => {
                    const characterBlock = event.target.closest('.character_select');
                    if (!characterBlock) return;
                    
                    setTimeout(async () => {
                        // 使用 SillyTavern.getContext() 来安全地访问全局变量
                        const characters = SillyTavern.getContext().characters;
                        const chid = characterBlock.dataset.chid;
                        const character = characters[chid];

                        if (!character || !character.avatar) return;

                        const bindings = loadJSON(CHARACTER_THEME_BINDINGS_KEY, {});
                        const boundTheme = bindings[character.avatar];

                        if (boundTheme) {
                            const themeSelect = document.querySelector('#themes');
                            const resolved = findOptionWithTagFallback(themeSelect, boundTheme);
                            const targetTheme = resolved?.option?.value;

                            if (targetTheme) {
                                if (resolved.healedName) {
                                    bindings[character.avatar] = targetTheme;
                                    saveJSON(CHARACTER_THEME_BINDINGS_KEY, bindings);
                                }
                                if (themeSelect.value !== targetTheme) {
                                    console.log(`[Theme Manager] Applying bound theme via click: ${targetTheme}`);
                                    await ensureNativeThemeFresh(targetTheme);
                                    themeSelect.value = targetTheme;
                                    themeSelect.dispatchEvent(new Event('change'));
                                    toastr.info(`已自动应用角色绑定的美化：<b>${escapeHtml(targetTheme)}</b>`, '', {timeOut: 2000, escapeHtml: false});
                                }
                            }
                        }
                    }, 50);
                });

                // 监听欢迎页面“最近的聊天”列表的点击事件，以自动应用美化
                document.getElementById('chat').addEventListener('click', (event) => {
                    // 1. 检查点击的是否是聊天记录项
                    const recentChatBlock = event.target.closest('.recentChat');

                    // 如果不是，或者找不到，就直接退出
                    if (!recentChatBlock) return;

                    // 2. 从 data-avatar 属性直接获取角色头像文件名
                    const characterAvatar = recentChatBlock.dataset.avatar;
                    if (!characterAvatar) return;

                    // 使用一个短暂的延时，确保SillyTavern的其他点击处理已完成
                    setTimeout(async () => {
                        // 3. 接下来的逻辑与你已有的功能完全相同
                        const bindings = loadJSON(CHARACTER_THEME_BINDINGS_KEY, {});
                        const boundTheme = bindings[characterAvatar];

                        if (boundTheme) {
                            const themeSelect = document.querySelector('#themes');
                            const resolved = findOptionWithTagFallback(themeSelect, boundTheme);
                            const targetTheme = resolved?.option?.value;

                            if (targetTheme) {
                                if (resolved.healedName) {
                                    bindings[characterAvatar] = targetTheme;
                                    saveJSON(CHARACTER_THEME_BINDINGS_KEY, bindings);
                                }
                                if (themeSelect.value !== targetTheme) {
                                    console.log(`[Theme Manager] 从欢迎页应用绑定的美化: ${targetTheme}`);
                                    await ensureNativeThemeFresh(targetTheme);
                                    themeSelect.value = targetTheme;
                                    themeSelect.dispatchEvent(new Event('change'));
                                    toastr.info(`已自动应用角色绑定的美化：<b>${escapeHtml(targetTheme)}</b>`, '', {timeOut: 2000, escapeHtml: false});
                                }
                            }
                        }
                    }, 50); // 50毫秒的延时通常足够了
                });

                // ==========================================================
                // ======================= 功能结束 =========================
                // ==========================================================


                // 必须先等缓存填充完，再 buildThemeUI；否则两个异步竞态，
                // build 可能抢在缓存就绪前渲染，导致 has-preview 漏加、刷新后随机丢失发光。
                // 这里不在 async 上下文，用 .then 链保证顺序。
                // 【手机端零负载秒开】进入酒馆首页/自动加载长聊天时，顶栏「用户设置」抽屉处于关闭状态，
                // 启动期绝不发起 settings/get、绝不打开 IndexedDB、绝不构建大列表 DOM，零内存峰值秒进聊天！
                const isInitiallyCollapsed = loadCollapseFlag();
                setCollapsed(isInitiallyCollapsed, false);
                knownSelectThemeNames = new Set(Array.from(originalSelect.options).map(o => o.value).filter(Boolean));
                recordCurrentActiveThemePaletteFromMemory();
                injectAndSyncOpaquePanelShield(opaquePanelsEnabled);
                syncChatBodyFontLock();
                setTimeout(() => {
                    if (opaquePanelsEnabled) injectAndSyncOpaquePanelShield(true);
                    if (chatFontLockEnabled) { fontCompRatioCache.clear(); syncChatBodyFontLock(); }
                }, 700);
                updateCurrentThemeBar();

                // 动态添加角色卡“绑定主题”按钮
                const controlsInterval = setInterval(() => {
                    const controlsContainer = document.querySelector('#avatar_controls .form_create_bottom_buttons_block');
                    if (controlsContainer && !document.querySelector('#link-theme-btn')) {
                        clearInterval(controlsInterval);
                        const linkButton = document.createElement('div');
                        linkButton.id = 'link-theme-btn';
                        linkButton.className = 'menu_button fa-solid fa-link';
                        linkButton.title = '为此角色绑定一个主题';
                        linkButton.setAttribute('data-i18n', '[title]为此角色绑定一个主题');
                        controlsContainer.appendChild(linkButton);
                    }
                }, 800);

                // 当用户点开「用户设置」抽屉或与美化面板交互时，瞬间按需初始化列表
                const userSettingsDrawer = document.getElementById('user-settings-block');
                const userSettingsToggle = document.querySelector('#user-settings-button, #user-settings-button .drawer-toggle');
                if (userSettingsToggle) {
                    userSettingsToggle.addEventListener('click', () => {
                        setTimeout(() => ensureThemeListInitialized(), 50);
                    }, { passive: true });
                }
                if (userSettingsDrawer) {
                    new MutationObserver(() => {
                        if (!userSettingsDrawer.classList.contains('closedDrawer')) {
                            ensureThemeListInitialized();
                        }
                    }).observe(userSettingsDrawer, { attributes: true, attributeFilter: ['class'] });
                }
                managerPanel.addEventListener('pointerdown', () => {
                    ensureThemeListInitialized();
                }, { once: true, passive: true });
                header.addEventListener('click', () => {
                    ensureThemeListInitialized();
                }, { passive: true });

                if ((!userSettingsDrawer || !userSettingsDrawer.classList.contains('closedDrawer')) && !isInitiallyCollapsed) {
                    setTimeout(() => ensureThemeListInitialized(), 1200);
                }

            } catch (error) {
                console.error("Theme Manager: 初始化过程中发生错误:", error);
            }
        }
    }, 250);
})();

