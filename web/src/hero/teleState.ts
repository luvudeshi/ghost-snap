/** Screen-space telestrator state, written by the 3D scene every frame and read by the SVG overlay. */
export const tele = {
  visible: false,
  /** Real defender, ghost and catch point in CSS pixels of the canvas. */
  ax: 0,
  ay: 0,
  bx: 0,
  by: 0,
  cx: 0,
  cy: 0,
  /** Yards between the defender and his ghost right now. */
  gap: 0,
  toBall: 0,
  ghostToBall: 0,
  landed: false,
  /** 0→1 draw-on progress of the loop since the throw. */
  drawn: 0,
}
