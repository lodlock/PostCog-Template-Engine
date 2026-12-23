// The harness menu: a floating button that opens a panel with the screen list, the active screen's
// controls and its log. Nothing of the harness takes fixed space, so a module gets the whole screen,
// also in landscape with the keyboard open (S1 follow-up, R2).
//
// The layer is a plain view inside the keyboard-avoiding area, not a native Modal: the button stays
// above the keyboard, and opening the menu does not take focus from a field. This is harness code,
// not PTE's overlay host (docs/ROADMAP.md).
import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View, type GestureResponderEvent, type LayoutChangeEvent } from 'react-native';
import { useScreenBack } from './back';
import { Button, styles } from './common';

const SIZE = 48;
const MARGIN = 8;
/** Movement in dp after which a touch on the button is a drag, not a tap. */
const DRAG_SLOP = 8;

/** Share of the free space left of and above the button, so rotation and the keyboard keep it on screen. */
export interface MenuPosition {
  x: number;
  y: number;
}
interface Area {
  width: number;
  height: number;
}
const DEFAULT_POSITION: MenuPosition = { x: 1, y: 0.6 };

/** Transparency of the button in percent. Below 100, so the button can always be found again. */
export const MAX_TRANSPARENCY = 90;
const TRANSPARENCY_STEP = 5;
const DEFAULT_TRANSPARENCY = 40;

export function toTransparency(percent: number): number {
  const stepped = Math.round(percent / TRANSPARENCY_STEP) * TRANSPARENCY_STEP;
  return Math.min(MAX_TRANSPARENCY, Math.max(0, stepped));
}

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));
const free = (total: number) => Math.max(0, total - SIZE - 2 * MARGIN);

export function buttonOffset(position: MenuPosition, area: Area): { left: number; top: number } {
  return { left: MARGIN + position.x * free(area.width), top: MARGIN + position.y * free(area.height) };
}

/** The position after dragging by (dx, dy). An axis without free space keeps its share. */
export function draggedPosition(start: MenuPosition, dx: number, dy: number, area: Area): MenuPosition {
  const w = free(area.width);
  const h = free(area.height);
  return { x: w > 0 ? clamp01(start.x + dx / w) : start.x, y: h > 0 ? clamp01(start.y + dy / h) : start.y };
}

// Screens put their controls in the menu through this store. Only the open panel subscribes to it, so
// a screen that updates its controls does not render the app again.
interface ContentStore {
  get: () => React.ReactNode;
  set: (content: React.ReactNode) => void;
  subscribe: (listener: () => void) => () => void;
}
function createContentStore(): ContentStore {
  let content: React.ReactNode = null;
  const listeners = new Set<() => void>();
  return {
    get: () => content,
    set(next) {
      content = next;
      listeners.forEach((l) => l());
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}
const MenuContext = React.createContext<ContentStore | null>(null);

export function MenuProvider(props: { children: React.ReactNode }) {
  const [store] = React.useState(createContentStore);
  return <MenuContext.Provider value={store}>{props.children}</MenuContext.Provider>;
}

/** Shows its children in the harness menu while the screen is mounted. Renders nothing in place. */
export function ScreenMenu(props: { children: React.ReactNode }) {
  const store = React.useContext(MenuContext);
  React.useEffect(() => store?.set(props.children), [store, props.children]);
  React.useEffect(() => () => store?.set(null), [store]);
  return null;
}

export function MenuRow(props: { children: React.ReactNode }) {
  return <View style={menuStyles.row}>{props.children}</View>;
}

/** `screens` receives a function that closes the menu. */
export function HarnessMenu(props: { screens: (close: () => void) => React.ReactNode }) {
  const window = useWindowDimensions();
  const [area, setArea] = React.useState<Area>({ width: window.width, height: window.height });
  const [position, setPosition] = React.useState(DEFAULT_POSITION);
  const [transparency, setTransparency] = React.useState(DEFAULT_TRANSPARENCY);
  const [dragging, setDragging] = React.useState(false);
  const [open, setOpen] = React.useState(false);
  const drag = React.useRef({ pageX: 0, pageY: 0, from: DEFAULT_POSITION });
  const close = React.useCallback(() => setOpen(false), []);

  const onLayout = (event: LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout;
    setArea({ width, height });
  };
  const moved = (event: GestureResponderEvent) => ({
    dx: event.nativeEvent.pageX - drag.current.pageX,
    dy: event.nativeEvent.pageY - drag.current.pageY,
  });

  return (
    <View testID="harness-menu-layer" onLayout={onLayout} style={[menuStyles.layer, { pointerEvents: 'box-none' }]}>
      {open ? (
        <MenuPanel alignEnd={position.x >= 0.5} onClose={close}>
          {props.screens(close)}
          <Text style={styles.heading}>Menu button</Text>
          <TransparencyControl value={transparency} onChange={setTransparency} />
        </MenuPanel>
      ) : (
        <View
          testID="harness-menu-handle"
          style={[menuStyles.handle, buttonOffset(position, area), { opacity: dragging ? 1 : 1 - transparency / 100 }]}
          onTouchStart={(event: GestureResponderEvent) => {
            drag.current = { pageX: event.nativeEvent.pageX, pageY: event.nativeEvent.pageY, from: position };
          }}
          // Taking the touch over cancels the Pressable's press, so a drag never opens the menu.
          onMoveShouldSetResponderCapture={(event: GestureResponderEvent) => {
            const { dx, dy } = moved(event);
            return Math.hypot(dx, dy) > DRAG_SLOP;
          }}
          onResponderGrant={() => setDragging(true)}
          onResponderMove={(event: GestureResponderEvent) => {
            const { dx, dy } = moved(event);
            setPosition(draggedPosition(drag.current.from, dx, dy, area));
          }}
          onResponderTerminationRequest={() => false}
          onResponderRelease={() => setDragging(false)}
          onResponderTerminate={() => setDragging(false)}
        >
          <Pressable
            testID="harness-menu-button"
            accessibilityRole="button"
            accessibilityLabel="Harness menu"
            accessibilityHint="Opens the screen list and controls. Drag to move."
            onPress={() => setOpen(true)}
            style={menuStyles.button}
          >
            <Text style={menuStyles.icon}>☰</Text>
          </Pressable>
        </View>
      )}
    </View>
  );
}

function MenuPanel(props: { alignEnd: boolean; onClose: () => void; children: React.ReactNode }) {
  const store = React.useContext(MenuContext);
  const content = React.useSyncExternalStore(store?.subscribe ?? noSubscription, store?.get ?? noContent, store?.get ?? noContent);
  // Registered after the active screen, so Back closes the menu first.
  useScreenBack(() => {
    props.onClose();
    return true;
  });
  return (
    <View style={[menuStyles.layer, menuStyles.panelArea, { alignItems: props.alignEnd ? 'flex-end' : 'flex-start' }]}>
      <Pressable testID="harness-menu-scrim" accessibilityRole="button" accessibilityLabel="Close menu" onPress={props.onClose} style={[menuStyles.layer, menuStyles.scrim]} />
      <View testID="harness-menu" accessibilityViewIsModal style={menuStyles.panel}>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={menuStyles.panelContent}>
          {content ? <Text style={styles.heading}>This screen</Text> : null}
          {content}
          <Text style={styles.heading}>Screens</Text>
          {props.children}
        </ScrollView>
      </View>
    </View>
  );
}

function TransparencyControl({ value, onChange }: { value: number; onChange: (value: number) => void }) {
  const width = React.useRef(0);
  const start = React.useRef({ x: 0, pageX: 0 });
  const setFrom = (x: number) => {
    if (width.current > 0) onChange(toTransparency((x / width.current) * MAX_TRANSPARENCY));
  };
  const share = `${(value / MAX_TRANSPARENCY) * 100}%` as const;
  return (
    <>
      <View style={menuStyles.transparencyHeader}>
        <Text testID="harness-menu-transparency-value" style={styles.note}>
          Transparency: {value}%
        </Text>
        {/* The real button is hidden while the menu is open. */}
        <View testID="harness-menu-preview" style={[menuStyles.preview, { opacity: 1 - value / 100 }]}>
          <Text style={menuStyles.icon}>☰</Text>
        </View>
      </View>
      <View style={menuStyles.transparencyRow}>
        <Button testID="harness-menu-transparency-dec" label="-" disabled={value <= 0} onPress={() => onChange(toTransparency(value - TRANSPARENCY_STEP))} />
        <View
          testID="harness-menu-transparency-track"
          style={menuStyles.track}
          onLayout={(event: LayoutChangeEvent) => {
            width.current = event.nativeEvent.layout.width;
          }}
          onStartShouldSetResponder={() => true}
          onResponderGrant={(event: GestureResponderEvent) => {
            start.current = { x: event.nativeEvent.locationX, pageX: event.nativeEvent.pageX };
            setFrom(start.current.x);
            return true; // keeps the panel from scrolling during the drag
          }}
          onResponderMove={(event: GestureResponderEvent) => setFrom(start.current.x + event.nativeEvent.pageX - start.current.pageX)}
          onResponderTerminationRequest={() => false}
        >
          <View style={menuStyles.trackBar} />
          <View style={[menuStyles.trackThumb, { left: share }]} />
        </View>
        <Button testID="harness-menu-transparency-inc" label="+" disabled={value >= MAX_TRANSPARENCY} onPress={() => onChange(toTransparency(value + TRANSPARENCY_STEP))} />
      </View>
    </>
  );
}

const noSubscription = () => () => undefined;
const noContent = () => null;

const menuStyles = StyleSheet.create({
  layer: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 },
  handle: { position: 'absolute', width: SIZE, height: SIZE },
  button: { flex: 1, borderRadius: SIZE / 2, borderWidth: 2, borderColor: '#FFFFFF', backgroundColor: '#1D4ED8', alignItems: 'center', justifyContent: 'center' },
  icon: { color: '#FFFFFF', fontSize: 20 },
  preview: { width: SIZE, height: SIZE, borderRadius: SIZE / 2, backgroundColor: '#1D4ED8', alignItems: 'center', justifyContent: 'center' },
  transparencyHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingRight: 12 },
  transparencyRow: { flexDirection: 'row', alignItems: 'center', gap: 16, paddingHorizontal: 12, paddingVertical: 4 },
  track: { flex: 1, height: SIZE, justifyContent: 'center' },
  trackBar: { height: 6, borderRadius: 3, backgroundColor: '#94A3B8', pointerEvents: 'none' },
  trackThumb: { position: 'absolute', width: 20, height: 20, marginLeft: -10, borderRadius: 10, backgroundColor: '#1D4ED8', pointerEvents: 'none' },
  scrim: { backgroundColor: 'rgba(15,23,42,0.2)' },
  panelArea: { padding: MARGIN, justifyContent: 'center' },
  // Narrower than a landscape screen, so the effect of a control stays visible beside the panel.
  panel: { width: 340, maxWidth: '100%', maxHeight: '100%', flexShrink: 1, borderRadius: 12, borderWidth: 1, borderColor: '#94A3B8', backgroundColor: '#FFFFFF', overflow: 'hidden' },
  panelContent: { paddingBottom: 12, gap: 4 },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingHorizontal: 12, paddingVertical: 4 },
});
