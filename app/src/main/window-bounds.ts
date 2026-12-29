export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

/**
 * Move a window rect so it lies inside the display's work area.
 * If it does not fit, the bottom-right corner (where the pet sits) wins.
 */
export function keepOnScreen(win: Rect, area: Rect): Rect {
  const x = Math.min(Math.max(win.x, area.x), area.x + area.width - win.width)
  const y = Math.min(Math.max(win.y, area.y), area.y + area.height - win.height)
  return { x: Math.round(x), y: Math.round(y), width: win.width, height: win.height }
}

/** The pet's box (see .pet-container in Pet.css); the rest of the window is transparent or badges. */
const PET_BOX = 124
/** How far the box may pass the side and bottom edges: roughly the empty margin around the drawing. */
const EDGE_OVERHANG = 24

/**
 * Move a window rect so the pet itself stays on the display; the window around it may hang off.
 * The pet is centered in the window, `petBottom` px above its bottom edge.
 * It may cover the Dock (it floats above it) but not the menu bar.
 */
export function keepPetOnScreen(win: Rect, petBottom: number, display: { bounds: Rect; workArea: Rect }): Rect {
  const petX = (win.width - PET_BOX) / 2
  const petY = win.height - petBottom - PET_BOX
  const { bounds, workArea } = display
  const pet = keepOnScreen(
    { x: win.x + petX, y: win.y + petY, width: PET_BOX, height: PET_BOX },
    {
      x: bounds.x - EDGE_OVERHANG,
      y: workArea.y,
      width: bounds.width + EDGE_OVERHANG * 2,
      height: bounds.y + bounds.height + EDGE_OVERHANG - workArea.y
    }
  )
  return { x: Math.round(pet.x - petX), y: Math.round(pet.y - petY), width: win.width, height: win.height }
}
