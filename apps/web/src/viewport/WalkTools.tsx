import { useT } from '../i18n/index.ts';
import { shortcutLabel, useShortcuts } from '../app/shortcuts.ts';

export function WalkTools(){
  const t=useT();
  const bindings = useShortcuts((state) => state.overrides);
  return <div className="glass walk-tools"><span>{t('shell.walk.keys', {
    forward: shortcutLabel('view3d.forward', bindings), back: shortcutLabel('view3d.back', bindings),
    left: shortcutLabel('view3d.left', bindings), right: shortcutLabel('view3d.right', bindings),
    yawLeft: shortcutLabel('view3d.yawLeft', bindings), yawRight: shortcutLabel('view3d.yawRight', bindings),
    lookUp: shortcutLabel('view3d.lookUp', bindings), lookDown: shortcutLabel('view3d.lookDown', bindings),
  })}</span></div>;
}
