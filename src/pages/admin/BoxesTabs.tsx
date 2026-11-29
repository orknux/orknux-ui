import { Link } from 'react-router-dom';
import { t } from '../../i18n';
import styles from './BoxesTabs.module.css';

/**
 * Boxes and Recipes, as two tabs of one page.
 *
 * A recipe is a box's - each box says which catalogs it shows - so the two are
 * one place in the admin menu, the way Plugins keeps Installed and Catalog
 * together. Links rather than buttons: each tab keeps its own address, so a
 * recipe link sent to somebody still opens on Recipes.
 */
export function BoxesTabs({ current }: { current: 'boxes' | 'recipes' }) {
  return (
    <nav className={styles.tabs} role="tablist" aria-label={t('Boxes')} data-boxes-tabs="">
      <Link
        to="/admin/boxes"
        role="tab"
        aria-selected={current === 'boxes'}
        className={current === 'boxes' ? `${styles.tab} ${styles.tabOn}` : styles.tab}
      >
        {t('Boxes')}
      </Link>
      <Link
        to="/admin/recipes"
        role="tab"
        aria-selected={current === 'recipes'}
        className={current === 'recipes' ? `${styles.tab} ${styles.tabOn}` : styles.tab}
      >
        {t('Recipes')}
      </Link>
    </nav>
  );
}
