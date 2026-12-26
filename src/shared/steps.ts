// Guided steps for a story map, and the labels every step ends with: what was
// measured, what was estimated, and what nobody knows.

export type Sure = "measured" | "estimated" | "unknown";
export type SureLine = [Sure, html: string];

const MARKS: Record<Sure, string> = {
  measured: '<circle cx="7" cy="7" r="4.6" fill="currentColor"/>',
  estimated: '<circle cx="7" cy="7" r="4.4" fill="none" stroke="currentColor" stroke-width="2"/>',
  unknown: '<path d="M4 4.6C4 2.7 5.3 1.7 7 1.7s3 1 3 2.6C10 6.6 7 6.5 7 9.1M7 11.5v1.4" fill="none" stroke="currentColor" stroke-width="2"/>',
};
const WORDS: Record<Sure, string> = { measured: "Measured", estimated: "Estimated", unknown: "Not known" };

export const sureHtml = (lines: SureLine[]): string =>
  lines.length ? `<ul class="sure">${lines.map(([k, t]) => `<li><svg viewBox="0 0 14 14" aria-hidden="true">${MARKS[k]}</svg><strong>${WORDS[k]}:</strong> ${t}</li>`).join("")}</ul>` : "";

/** A step's words. Trusted HTML. */
export interface Telling {
  title: string;
  body: string;
  sure: SureLine[];
}

export const tellingHtml = (t: Telling): string => `<h2>${t.title}</h2>${t.body}${sureHtml(t.sure)}`;

/** Back, Next, and a dot per step. Expects #back, #next, and #track. */
export class StepNav {
  private back = document.getElementById("back") as HTMLButtonElement;
  private next = document.getElementById("next") as HTMLButtonElement;
  private track = document.getElementById("track")!;
  at = 0;

  constructor(private names: string[], private go: (i: number) => void) {
    this.back.addEventListener("click", () => this.go(this.at - 1));
    this.next.addEventListener("click", () => this.go(this.at + 1));
    this.track.addEventListener("click", (e) => {
      const b = (e.target as Element).closest<HTMLElement>("[data-step]");
      if (b) this.go(Number(b.dataset.step));
    });
    addEventListener("keydown", (e) => {
      const el = e.target as HTMLElement;
      if (e.metaKey || e.ctrlKey || e.altKey || document.querySelector("dialog[open]") || el.closest("input,select,textarea,nav.site")) return;
      if (e.key === "ArrowRight" && this.at < this.names.length - 1) this.go(this.at + 1);
      else if (e.key === "ArrowLeft" && this.at > 0) this.go(this.at - 1);
    });
  }

  render(at: number): void {
    this.at = at;
    this.back.disabled = at === 0;
    this.next.disabled = at === this.names.length - 1;
    this.track.innerHTML = this.names
      .map((n, i) => `<button type="button" data-step="${i}"${i <= at ? ' class="on"' : ""}${i === at ? ' aria-current="step"' : ""} aria-label="Step ${i + 1}: ${n}"><i></i></button>`)
      .join("");
  }
}
