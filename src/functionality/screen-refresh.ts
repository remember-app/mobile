import { loadAvatar } from '@/functionality/account/avatar';
import { loadAnalysisJobs } from '@/functionality/analysis/jobs';
import { refreshSession } from '@/functionality/auth/session';
import { loadContacts } from '@/functionality/contact/contacts';
import { loadLabels } from '@/functionality/label/labels';
import { loadGallery } from '@/functionality/media/gallery';
import { loadMontages } from '@/functionality/montage/montages';
import { loadMovies } from '@/functionality/movie/movies';
import { loadMembers } from '@/functionality/project/members';
import { loadProjects } from '@/functionality/project/projects';
import { loadOwnSongs } from '@/functionality/song/mine';
import { loadLibrarySongs, loadProjectSongs } from '@/functionality/song/songs';
import { hydrateProject } from '@/functionality/start';
import type { ProjectId } from '@/types/id';

const quiet = (run: () => Promise<unknown>) => void run().catch(() => undefined);

/** Экран открыт: показать кеш и обновить в фоне то, что просрочено. */
export function refreshScreen(pathname: string): void {
  quiet(() => refreshSession());

  if (pathname === '/' || pathname === '/home' || pathname === '/create') {
    quiet(() => loadProjects());
    quiet(() => loadAvatar());
  }
  if (pathname === '/create' || pathname.startsWith('/contacts')) {
    quiet(() => loadContacts());
  }
  if (pathname.startsWith('/profile')) {
    quiet(() => loadAvatar());
    quiet(() => loadContacts());
    quiet(() => loadOwnSongs());
  }
  if (pathname === '/songs') {
    quiet(() => loadOwnSongs());
  }
  if (pathname.endsWith('/new-montage')) {
    quiet(() => loadLibrarySongs());
  }
  if (!pathname.startsWith('/project/')) return;

  const projectId = pathname.split('/')[2];
  if (!projectId) return;
  const id = projectId as ProjectId;

  hydrateProject(id);
  quiet(() => loadProjects());
  quiet(() => loadAvatar());
  quiet(() => loadGallery(id));
  quiet(() => loadLabels(id));
  quiet(() => loadMembers(id));
  quiet(() => loadMontages(id));
  quiet(() => loadMovies(id));
  quiet(() => loadProjectSongs(id));
  quiet(() => loadAnalysisJobs(id));
}
