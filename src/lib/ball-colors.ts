// 悬浮球配色：对蓝色 SVG 整体做色相旋转，各面明暗关系保持一致。
// CSS hue-rotate 是 RGB 矩阵旋转，部分色相会变暗，所以按颜色补一点饱和度和亮度。
export interface BallColor {
  id: string
  name: string
  filter: string
}

export const BALL_COLORS: BallColor[] = [
  { id: 'blue', name: '海蓝', filter: 'none' },
  { id: 'teal', name: '青碧', filter: 'hue-rotate(-32deg) saturate(1.15) brightness(1.08)' },
  { id: 'green', name: '草绿', filter: 'hue-rotate(-75deg) saturate(1.4) brightness(1.28)' },
  { id: 'purple', name: '黛紫', filter: 'hue-rotate(53deg) saturate(1.15) brightness(1.15)' },
  { id: 'pink', name: '樱粉', filter: 'hue-rotate(108deg) saturate(1.05) brightness(1.08)' },
  { id: 'orange', name: '暖橙', filter: 'hue-rotate(176deg) saturate(1.5) brightness(1.45)' },
]

export function ballFilter(id: string): string {
  return (BALL_COLORS.find((c) => c.id === id) || BALL_COLORS[0]).filter
}

export function ballColorName(id: string): string {
  return (BALL_COLORS.find((c) => c.id === id) || BALL_COLORS[0]).name
}
