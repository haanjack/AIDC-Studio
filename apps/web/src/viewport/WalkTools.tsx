import {useT} from '../i18n/index.ts';

export function WalkTools(){
  const t=useT();
  return <div className="glass walk-tools"><span>{t('shell.walk.keys')}</span></div>;
}
