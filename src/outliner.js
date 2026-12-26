function getOutlinerSvg(obj) {
  if (obj.isPointLight) return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 18h6M10 22h4M12 2a7 7 0 0 0-4 12.7V17h8v-2.3A7 7 0 0 0 12 2z"/></svg>`;
  if (obj.userData.isHeroCharacter) return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="7" r="4"/><path d="M5.5 21a6.5 6.5 0 0 1 13 0"/></svg>`;
  if (obj.userData.isPedestal) return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><ellipse cx="12" cy="12" rx="9" ry="4"/><path d="M3 12v4c0 2.2 4 4 9 4s9-1.8 9-4v-4"/></svg>`;
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 3l8 4.5v9L12 21l-8-4.5v-9L12 3z"/></svg>`;
}

const EYE_OPEN_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12z"/><circle cx="12" cy="12" r="3"/></svg>`;
const EYE_OFF_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M17.94 17.94A10.9 10.9 0 0 1 12 19c-7 0-11-7-11-7a21.8 21.8 0 0 1 5.06-5.94M9.9 4.24A9.1 9.1 0 0 1 12 4c7 0 11 7 11 7a21.8 21.8 0 0 1-3.16 4.19M1 1l22 22"/></svg>`;
const DEL_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 6L6 18M6 6l12 12"/></svg>`;

export function renderSceneOutliner({
  outlinerList,
  outlinerCount,
  sceneObjects,
  selectedObject,
  heroCharacterObject,
  searchQuery = "",
  onSelect,
  onToggleVisibility,
  onDelete,
  onRename,
}) {
  const q = searchQuery.trim().toLowerCase();
  const visibleObjects = q ? sceneObjects.filter((obj) => (obj.name || "").toLowerCase().includes(q)) : sceneObjects;
  outlinerCount.textContent = q ? `${visibleObjects.length}/${sceneObjects.length}` : String(sceneObjects.length);
  outlinerList.innerHTML = "";

  visibleObjects.forEach((obj) => {
    const row = document.createElement("div");
    row.className = `outliner-item${selectedObject === obj ? " selected" : ""}`;

    const iconSpan = document.createElement("span");
    iconSpan.className = "outliner-icon";
    iconSpan.innerHTML = getOutlinerSvg(obj);

    const nameSpan = document.createElement("span");
    nameSpan.className = "outliner-name";
    nameSpan.textContent = obj.name;
    nameSpan.title = "Double-click to rename";

    nameSpan.addEventListener("dblclick", (e) => {
      e.stopPropagation();
      const input = document.createElement("input");
      input.type = "text";
      input.value = obj.name;
      input.className = "outliner-rename-input";
      let done = false;
      const rerender = () => renderSceneOutliner({ outlinerList, outlinerCount, sceneObjects, selectedObject, heroCharacterObject, searchQuery, onSelect, onToggleVisibility, onDelete, onRename });
      const finish = (commit) => {
        if (done) return;
        done = true;
        if (commit && input.value.trim()) onRename(obj, input.value.trim());
        else rerender();
      };
      input.addEventListener("blur", () => finish(true));
      input.addEventListener("keydown", (ev) => {
        if (ev.key === "Enter") { ev.preventDefault(); finish(true); }
        if (ev.key === "Escape") { ev.preventDefault(); finish(false); }
      });
      nameSpan.replaceWith(input);
      input.focus();
      input.select();
    });

    const actions = document.createElement("div");
    actions.className = "outliner-actions";

    const eyeBtn = document.createElement("button");
    eyeBtn.type = "button";
    eyeBtn.className = `icon-btn${obj.visible ? "" : " off"}`;
    eyeBtn.title = obj.visible ? "Hide object" : "Show object";
    eyeBtn.setAttribute("aria-label", eyeBtn.title);
    eyeBtn.innerHTML = obj.visible ? EYE_OPEN_SVG : EYE_OFF_SVG;
    eyeBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      onToggleVisibility(obj);
    });
    actions.appendChild(eyeBtn);

    if (obj !== heroCharacterObject) {
      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "icon-btn";
      delBtn.title = "Delete object";
      delBtn.setAttribute("aria-label", delBtn.title);
      delBtn.innerHTML = DEL_SVG;
      delBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        onDelete(obj);
      });
      actions.appendChild(delBtn);
    }

    row.append(iconSpan, nameSpan, actions);
    row.addEventListener("click", () => onSelect(obj));
    outlinerList.appendChild(row);
  });
}
