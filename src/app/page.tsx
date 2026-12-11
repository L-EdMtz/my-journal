import { getCurrentUser, isSessionLocked } from "@/lib/auth";
import { listEntriesForUser } from "@/lib/repo";
import AuthCover from "@/components/AuthCover";
import DiaryApp from "@/components/DiaryApp";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const user = await getCurrentUser();

  if (!user) {
    return <AuthCover />;
  }

  const locked = await isSessionLocked();
  // When locked, do not ship private diary entries in the SSR HTML payload
  const initialEntries = locked ? [] : await listEntriesForUser(user.id);

  return (
    <DiaryApp
      user={user}
      initialEntries={initialEntries}
      initialLocked={locked}
    />
  );
}
