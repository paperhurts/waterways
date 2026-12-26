// The animals, drawn by hand on a canvas. Each faces right and is about 46 units long;
// `phase` is where it is in its swim stroke.

import type { AnimalKind } from "../shared/types";

interface Look {
  name: string;
  fact: string;
  color: string;
  /** Drawn from the side (flipped to face left), or else from above (turned any way). */
  side?: boolean;
  belly?: string;
  tip?: string;
  shell?: string;
}

export const LOOKS: Record<AnimalKind, Look> = {
  white: { name: "Great white shark", color: "#7f95a3", side: true, belly: "#f3f7f6", fact: "Great whites hunt seals up north in summer. When the water cools, many swim to Florida for the winter." },
  bull: { name: "Bull shark", color: "#a9bfcb", side: true, fact: "Bull sharks can live in salt water and in fresh water." },
  blacktip: { name: "Blacktip shark", color: "#c0cdd2", side: true, tip: "#10242c", fact: "Each winter thousands of blacktips gather off southeast Florida. In spring they swim north." },
  spinner: { name: "Spinner shark", color: "#cbd3cf", side: true, tip: "#22343a", fact: "Spinner sharks leap out of the water and spin when they hunt." },
  manatee: { name: "Manatee", color: "#c3c8c0", side: true, fact: "Manatees can’t handle cold water. In winter they crowd into warm springs." },
  manta: { name: "Manta ray", color: "#55728a", fact: "Mantas are huge and gentle. They eat tiny drifting animals." },
  cownose: { name: "Cownose ray", color: "#b98d5e", fact: "Cownose rays travel in big schools and crunch clams." },
  green: { name: "Green turtle", color: "#8dbb6b", shell: "#4f7d45", fact: "Grown-up green turtles eat mostly seagrass." },
  kemps: { name: "Kemp’s ridley turtle", color: "#c9d0b4", shell: "#8c9a80", fact: "Kemp’s ridleys are the smallest sea turtles, and the most endangered." },
  loggerhead: { name: "Loggerhead turtle", color: "#e9bd7a", shell: "#b06a3a", fact: "Loggerheads have big heads and strong jaws for crushing shells." },
  marlin: { name: "Blue marlin", color: "#4f8fe0", side: true, fact: "Blue marlin can cross whole oceans." },
};

const EDGE = "#04202b";

export function drawCreature(c: CanvasRenderingContext2D, kind: AnimalKind, phase: number): void {
  const look = LOOKS[kind];
  const wave = Math.sin(phase);
  const shape = (d: string) => {
    const p = new Path2D(d);
    c.fill(p);
    c.stroke(p);
  };
  const patch = (color: string, d: string) => {
    c.fillStyle = color;
    c.fill(new Path2D(d));
    c.fillStyle = look.color;
  };
  const eye = (x: number, y: number, r = 1.4) => {
    c.fillStyle = EDGE;
    c.beginPath();
    c.arc(x, y, r, 0, 7);
    c.fill();
    c.fillStyle = look.color;
  };
  /** Draw a part around its own joint. */
  const part = (x: number, y: number, turn: number, draw: () => void) => {
    c.save();
    c.translate(x, y);
    c.rotate(turn);
    draw();
    c.restore();
  };
  c.lineJoin = c.lineCap = "round";
  c.lineWidth = 1.6;
  c.strokeStyle = EDGE;
  c.fillStyle = look.color;

  if (kind === "manatee") {
    part(-15, 0, wave * 0.22, () => shape("M2,-4 Q-6,-7 -11,-4 Q-15,0 -11,4 Q-6,7 2,4Z"));
    shape("M22,1 Q23,-3 18,-5 Q10,-11 -3,-10 Q-14,-8 -17,-1 Q-14,8 -2,9 Q10,9 17,5 Q21,5 22,1Z");
    part(7, 6, 0.5 + wave * 0.25, () => shape("M-3,-1 Q-5,8 -1,11 Q3,9 3,0Z"));
    eye(16, -2);
    c.stroke(new Path2D("M21,2.4 Q18.5,3.6 16.5,2.6"));
  } else if (kind === "marlin") {
    part(-15, 0, wave * 0.24, () => shape("M3,-1.5 L-6,-11 Q-3.5,-3 -4,0 Q-3.5,3 -6,11 L3,1.5Z"));
    shape("M10,-4.6 Q6,-16 1,-11 Q-3,-7 -9,-3.4Z");
    shape("M29,0 L16,-2.6 Q5,-6.5 -14,-1.4 L-14,1.6 Q3,6.6 16,2 L18,1Z");
    shape("M8,3.6 L1,10 L3,4Z");
    eye(14, -0.7, 1.3);
  } else if (look.side) {
    // Sharks: tail, back fin, body, side fin, gills.
    part(-14, 0, wave * 0.24, () => {
      shape("M4,-2.4 L-9,-10 Q-6,-3 -6.4,0 Q-6,2 -8,6 L3,2.4Z");
      if (look.tip) patch(look.tip, "M-9,-10 L-5.6,-8 L-7,-5.6Z");
    });
    shape("M5,-5.6 Q0,-9 -3,-14 Q-5.6,-9 -6,-5Z");
    if (look.tip) patch(look.tip, "M-3,-14 L.2,-10 L-4.8,-10.4Z");
    shape("M22,-.6 Q14,-7 1,-6.4 Q-9,-5.4 -16,-1.4 L-16,1.8 Q-6,5.6 5,5.4 Q15,5 22,-.6Z");
    if (look.belly) patch(look.belly, "M21.4,.2 Q17,.9 13,.6 Q6,2.4 -2,1.4 Q-9,1.6 -15.4,.6 L-15.4,1.4 Q-6,4.9 5,4.7 Q14,4.3 21.4,.2Z");
    part(6, 4, wave * 0.1, () => {
      shape("M3,-.6 Q-1,6 -6,10 Q-6,4 -3,0Z");
      if (look.tip) patch(look.tip, "M-6,10 L-3.4,7 L-5.9,6.6Z");
    });
    eye(15.5, -1.8);
    c.lineWidth = 1;
    c.stroke(new Path2D("M8,-2.4 L7.2,1.4 M9.8,-2.4 L9,1.4 M11.6,-2.4 L10.8,1.4"));
  } else if (look.shell) {
    for (const s of [1, -1]) {
      part(8, s * 6, s * (0.75 + wave * 0.42), () => shape(`M4,0 Q2,${s * 13} -4,${s * 16} Q-6,${s * 7} -4,0Z`));
      part(-10, s * 6, s * (1.05 - wave * 0.28), () => shape(`M3,0 Q1,${s * 7} -2,${s * 8} Q-4,${s * 4} -3,0Z`));
    }
    const head = kind === "loggerhead" ? 1.25 : 1;
    c.beginPath();
    c.ellipse(16.5, 0, 6 * head, 4.4 * head, 0, 0, 7);
    c.fill();
    c.stroke();
    eye(19, -2.3 * head, 1);
    eye(19, 2.3 * head, 1);
    c.fillStyle = look.shell;
    shape("M13,0 C12,-12 -8,-12 -16,0 C-8,12 12,12 13,0Z");
    c.lineWidth = 1;
    c.globalAlpha *= 0.55;
    c.stroke(new Path2D("M-7,-7.4 Q-4,0 -7,7.4 M0,-7.4 Q3,0 0,7.4 M7,-7.4 Q10,0 7,7.4 M-14,0 L12,0"));
  } else {
    // Rays, from above, beating their wings.
    const wing = 15 + wave * 5;
    c.stroke(new Path2D(`M-12,0 Q-24,${wave * 2} -33,${wave * 3}`));
    if (kind === "manta") {
      shape("M12,-4 Q18,-5.6 18,-2.6 L12,-1.4Z");
      shape("M12,4 Q18,5.6 18,2.6 L12,1.4Z");
    }
    shape(`M13,0 Q12,-5 6,-7 Q0,${-wing} -7,${-wing - 3} Q-6,-6 -13,0 Q-6,6 -7,${wing + 3} Q0,${wing} 6,7 Q12,5 13,0Z`);
    eye(9.4, -4, 1);
    eye(9.4, 4, 1);
    if (kind === "manta") {
      c.fillStyle = "#e8f2f5";
      c.globalAlpha *= 0.7;
      c.beginPath();
      c.ellipse(2.6, -5.4, 3.4, 1.5, 0.5, 0, 7);
      c.ellipse(2.6, 5.4, 3.4, 1.5, -0.5, 0, 7);
      c.fill();
    }
  }
}

/** A corked bottle with a note in it, about 28 units tall. */
export function drawBottle(c: CanvasRenderingContext2D): void {
  c.lineJoin = "round";
  c.lineWidth = 1.7;
  c.strokeStyle = EDGE;
  c.fillStyle = "rgba(214,250,240,.92)";
  const glass = new Path2D("M-5,11 Q-7,11 -7,8 L-7,-1 Q-7,-6 -3,-8 L-3,-13 L3,-13 L3,-8 Q7,-6 7,-1 L7,8 Q7,11 5,11Z");
  c.fill(glass);
  c.stroke(glass);
  c.fillStyle = "#c98a4a";
  c.fillRect(-2.6, -17, 5.2, 4.6);
  c.strokeRect(-2.6, -17, 5.2, 4.6);
  c.fillStyle = "#fff3d6";
  c.fillRect(-3.6, -3, 7.2, 10);
  c.strokeRect(-3.6, -3, 7.2, 10);
}
