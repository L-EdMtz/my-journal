import { getCurrentUser, isSessionLocked } from "@/lib/auth";
import { listEntriesForUser, listFoldersForUser } from "@/lib/repo";
import AuthCover from "@/components/AuthCover";
import DiaryApp from "@/components/DiaryApp";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const user = await getCurrentUser();

  if (!user) {
    return <AuthCover />;
  }

  const locked = await isSessionLocked();
  // When locked, do not ship private diary entries or folders in the SSR HTML payload
  const [initialEntries, initialFolders] = locked
    ? [[], []]
    : await Promise.all([
        listEntriesForUser(user.id),
        listFoldersForUser(user.id),
      ]);

  return (
    <DiaryApp
      user={user}
      initialEntries={initialEntries}
      initialFolders={initialFolders}
      initialLocked={locked}
    />
  );
}
