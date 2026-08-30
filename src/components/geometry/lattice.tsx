import {
  Canvas,
  Group,
  LinearGradient,
  Path,
  RadialGradient,
  Rect,
  vec,
} from '@shopify/react-native-skia';
import { useMemo, useState } from 'react';
import { StyleSheet, View, type LayoutChangeEvent, type StyleProp, type ViewStyle } from 'react-native';

import { lattice as latticeTokens, type LatticeVariant } from '@/theme/tokens';

import { makeLatticePath } from './paths';

/**
 * The lattice is a depth device, not a texture: it fades away from wherever
 * copy sits. Pick the variant by where the copy lives on the surface (spec §5.3).
 */
export type LatticeFade =
  /** Radial from the top-right — general panels. Lattice strongest at top-right. */
  | 'default'
  /** Linear top→bottom — wide bands with copy at both ends. */
  | 'top'
  /** Radial, transparent at centre — centred stacks; lattice lives in the corners. */
  | 'edges'
  /** Radial from the top-left — copy left, calligraphy right. */
  | 'left'
  /** No fade — panels with no copy over them. */
  | 'flat';

type LatticeProps = {
  /**
   * The surface's own foreground colour — gold on ivory, cream on evergreen.
   * Never a fixed hex: pass a token from the active theme.
   */
  color: string;
  fade?: LatticeFade;
  density?: LatticeVariant;
  style?: StyleProp<ViewStyle>;
};

const OPAQUE = 'white';
const CLEAR = 'transparent';

/**
 * The fade masks multiply an alpha ramp into the pattern layer. These are the
 * only gradients in the app, and they fade opacity, not colour (spec §5.4).
 */
function FadeMask({ fade, width, height }: { fade: LatticeFade; width: number; height: number }) {
  if (fade === 'flat') return null;

  if (fade === 'top') {
    return (
      <Rect x={0} y={0} width={width} height={height} blendMode="dstIn">
        <LinearGradient
          start={vec(0, 0)}
          end={vec(0, height)}
          colors={[OPAQUE, OPAQUE, CLEAR]}
          positions={[0, 0.22, 0.96]}
        />
      </Rect>
    );
  }

  // Radial variants: CSS-style `<rx> <ry> at <cx> <cy>`, where the radii are
  // percentages of width and height respectively. Skia radial gradients are
  // circular, so the ellipse comes from a scaleY about the centre.
  const specs = {
    default: { cx: 1, cy: 0, rx: 1.25, ry: 1.25, colors: [OPAQUE, OPAQUE, CLEAR], stops: [0, 0.3, 0.82] },
    left: { cx: 0, cy: 0, rx: 1.15, ry: 1.3, colors: [OPAQUE, OPAQUE, CLEAR], stops: [0, 0.28, 0.84] },
    edges: { cx: 0.5, cy: 0.46, rx: 0.72, ry: 0.58, colors: [CLEAR, OPAQUE], stops: [0, 1] },
  } as const;

  const spec = specs[fade];
  const centre = vec(spec.cx * width, spec.cy * height);
  const rx = spec.rx * width;
  const ry = spec.ry * height;

  return (
    <Rect x={0} y={0} width={width} height={height} blendMode="dstIn">
      <RadialGradient
        c={centre}
        r={rx}
        origin={centre}
        transform={[{ scaleY: ry / rx }]}
        colors={[...spec.colors]}
        positions={[...spec.stops]}
      />
    </Rect>
  );
}

/**
 * Rub el hizb lattice, sized to its parent. Drop it in as the first child of a
 * surface — it is absolutely positioned and never receives touches.
 */
export function Lattice({ color, fade = 'default', density = 'normal', style }: LatticeProps) {
  const [size, setSize] = useState({ width: 0, height: 0 });
  const { tile, opacity } = latticeTokens[density];

  const path = useMemo(
    () =>
      size.width > 0 && size.height > 0
        ? makeLatticePath(size.width, size.height, tile)
        : null,
    [size.width, size.height, tile]
  );

  const onLayout = (event: LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout;
    setSize((prev) => (prev.width === width && prev.height === height ? prev : { width, height }));
  };

  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, style]} onLayout={onLayout}>
      {path ? (
        <Canvas style={StyleSheet.absoluteFill}>
          <Group layer opacity={opacity}>
            <Path
              path={path}
              color={color}
              style="stroke"
              strokeWidth={latticeTokens.strokeWidth}
              strokeJoin="round"
              strokeCap="round"
            />
            <FadeMask fade={fade} width={size.width} height={size.height} />
          </Group>
        </Canvas>
      ) : null}
    </View>
  );
}
