import { THEMES } from './themes.js'

// Our own colours over OpenMapTiles data. `null` leaves a layer out.
export const CLASSICS = {
  light: { land: '#f3f3f0', water: '#c4d6e0', wood: '#e2e9dc', ice: '#ffffff', sand: '#efeadb', park: null, urban: '#e9e9e5', river: '#c4d6e0', building: '#dfdfda',
    border: '#a9a9ad', region: '#d3d3d3', road: '#ffffff', roadEdge: '#d6d6d1', rail: '#cfcfca', text: '#4a4f57', halo: '#f3f3f0', sea: '#7f9cad',
    ink: '#1d232b', band: '#ffffff', route: '#d1382c', marker: '#1d232b' },
  dark: { land: '#1d222b', water: '#10141b', wood: '#20292c', ice: '#2b323d', sand: '#24272c', park: null, urban: '#252b35', river: '#10141b', building: '#2b313c',
    border: '#5b6675', region: '#363e4a', road: '#39424f', roadEdge: '#1d222b', rail: '#313946', text: '#a9b4c2', halo: '#1d222b', sea: '#4d5c70',
    ink: '#f1f4f8', band: '#10141b', route: '#ffb224', marker: '#f1f4f8' },
  minimal: { land: '#ffffff', water: '#e4e6e8', wood: null, ice: null, sand: null, park: null, urban: null, river: null, building: null,
    border: '#c9ccd0', region: null, road: null, roadEdge: null, rail: null, text: null, halo: '#ffffff', sea: null,
    ink: '#111111', band: '#ffffff', route: '#111111', marker: '#111111' },
  atlas: { land: '#f0ead2', water: '#8cc3d4', wood: '#bcd3a0', ice: '#fbfdff', sand: '#f2dfae', park: '#cfe0b0', urban: '#e3d5bd', river: '#6fb0c6', building: '#d8c8ac',
    border: '#a0527d', region: '#cdbd9b', road: '#fffaf0', roadEdge: '#c9a877', rail: '#a89b86', text: '#473c2e', halo: '#f7f2e0', sea: '#2f7188',
    ink: '#23404b', band: '#fffaf0', route: '#b3261e', marker: '#23404b' },
  blueprint: { land: '#1f4e8c', water: '#173d70', wood: '#24569a', ice: '#2c62a8', sand: null, park: null, urban: '#285ca0', river: '#173d70', building: '#3569ae',
    border: '#a9c8ee', region: '#4577b8', road: '#7ba6dc', roadEdge: null, rail: '#4e7fbf', text: '#d5e5fa', halo: '#1f4e8c', sea: '#7ba6dc',
    ink: '#ffffff', band: '#173d70', route: '#ffffff', marker: '#ffffff' },
  sepia: { land: '#ead9b8', water: '#cdb890', wood: '#dccba3', ice: '#f3e8cf', sand: '#eeddb8', park: null, urban: '#dcc7a0', river: '#bfa87d', building: '#cfb88f',
    border: '#8a6b45', region: '#c5ad82', road: '#f6ebd3', roadEdge: '#b99c6f', rail: '#b59c74', text: '#5d4426', halo: '#ead9b8', sea: '#8b7248',
    ink: '#3f2b14', band: '#f3e8cf', route: '#8c2f1b', marker: '#3f2b14' },
  contrast: { land: '#ffffff', water: '#111111', wood: null, ice: null, sand: null, park: null, urban: '#ededed', river: '#111111', building: '#c9c9c9',
    border: '#777777', region: '#d0d0d0', road: '#8a8a8a', roadEdge: null, rail: null, text: '#111111', halo: '#ffffff', sea: '#9a9a9a',
    ink: '#111111', band: '#ffffff', route: '#e0312b', marker: '#111111' },
}
export const STYLES = { ...CLASSICS, ...THEMES }
export const familyOf = (style) => (THEMES[style] ? 'theme' : 'classic')
export const ATTRIBUTION = 'OpenFreeMap © OpenMapTiles · Data from OpenStreetMap (openstreetmap.org/copyright)'

export const FONTS = {
  outfit: { label: 'Outfit', family: 'TP Outfit', bold: 600 },
  inter: { label: 'Inter', family: 'TP Inter', bold: 700 },
  playfair: { label: 'Playfair Display', family: 'TP Playfair', bold: 700 },
  lora: { label: 'Lora', family: 'TP Lora', bold: 600 },
  oswald: { label: 'Oswald', family: 'TP Oswald', bold: 600 },
  caveat: { label: 'Caveat', family: 'TP Caveat', bold: 700 },
}
export const fontOf = (id, size, bold) => {
  const f = FONTS[id] ?? FONTS.outfit
  return `${bold ? f.bold : 400} ${size}px "${f.family}", "Segoe UI", "Noto Sans", "Hiragino Sans", "Yu Gothic", sans-serif`
}
