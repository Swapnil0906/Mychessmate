"use client";

import { defaults, modes, themeIds, themes, type Preferences } from "@/lib/themes";
import { Icon } from "@/components/ui/Icon";
import { ChessBoard } from "@/components/board/ChessBoard";
import { useTheme } from "./ThemeProvider";

export function Appearance() {
  const { preferences, update, saveFailed } = useTheme();
  const { theme, mode, board } = preferences;
  const palette = themes[board === "match" ? theme : board];

  return (
    <div className="appearance">
      <div>
        <fieldset>
          <legend>Appearance</legend>
          <div className="modes">
            {modes.map(id => (
              <label key={id}>
                <input className="sr-only" type="radio" name="mode" value={id}
                  checked={id === mode} onChange={() => update({ mode: id })} />
                <Icon name={id} size={18} />{id}
              </label>
            ))}
          </div>
        </fieldset>
        <fieldset>
          <legend>Application theme</legend>
          <div className="themes">
            {themeIds.map(id => (
              <label key={id}>
                <input className="sr-only" type="radio" name="theme" value={id}
                  checked={id === theme} onChange={() => update({ theme: id })} />
                <span className="swatch" style={{ background: themes[id].dark[3], color: themes[id].dark[0] }}>
                  {id === theme && <Icon name="check" size={16} />}
                </span>
                {themes[id].name}
              </label>
            ))}
          </div>
        </fieldset>
        <label className="block" htmlFor="board">Chessboard palette</label>
        <select id="board" value={board} onChange={event => update({ board: event.target.value as Preferences["board"] })}>
          <option value="match">Match application theme</option>
          {themeIds.map(id => <option key={id} value={id}>{themes[id].name}</option>)}
        </select>
        {saveFailed && <p role="alert">Storage unavailable. Changes apply only until reload.</p>}
      </div>
      <figure>
        <figcaption className="flex items-center justify-between">
          Live preview <small>{palette.name}</small>
        </figcaption>
        <ChessBoard mode="preview" label="Standard starting position, White at the bottom" />
      </figure>
      <button className="reset" type="button" onClick={() => update(defaults)}>
        <Icon name="reset" size={18} />Reset appearance
      </button>
    </div>
  );
}
