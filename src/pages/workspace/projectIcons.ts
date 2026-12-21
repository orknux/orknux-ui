import boxIcon from '../../assets/box.svg';
import briefcaseIcon from '../../assets/briefcase.svg';
import bugIcon from '../../assets/bug.svg';
import codeIcon from '../../assets/code.svg';
import flagIcon from '../../assets/flag.svg';
import folderIcon from '../../assets/folder.svg';
import globeIcon from '../../assets/globe.svg';
import kanbanIcon from '../../assets/kanban.svg';
import layersIcon from '../../assets/layers.svg';
import packageIcon from '../../assets/package.svg';
import rocketIcon from '../../assets/rocket.svg';
import tagIcon from '../../assets/tag.svg';

/** The icons a project can wear, by the name the server stores. `folder` is what none means. */
export const PROJECT_ICONS: Record<string, string> = {
  folder: folderIcon,
  rocket: rocketIcon,
  package: packageIcon,
  globe: globeIcon,
  bug: bugIcon,
  code: codeIcon,
  box: boxIcon,
  kanban: kanbanIcon,
  layers: layersIcon,
  briefcase: briefcaseIcon,
  tag: tagIcon,
  flag: flagIcon,
};

/** The picture for a stored icon name; a name this build does not know draws as a folder. */
export function projectIcon(name: string | null): string {
  return (name !== null ? PROJECT_ICONS[name] : undefined) ?? folderIcon;
}

/** The colours offered for a project: a few that read on both themes. */
export const PROJECT_COLORS = ['#5f8467', '#4f7fc4', '#c084fc', '#f59e0b', '#ef4444', '#22d3ee', '#f472b6'];
