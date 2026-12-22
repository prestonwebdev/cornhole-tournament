import { getProfile } from "@/lib/actions/auth";
import { getUserTeam } from "@/lib/actions/team";
import { getTournamentStatus } from "@/lib/actions/match";
import { MenuContent } from "@/components/menu/menu-content";
import { isTournamentLive } from "@/lib/tournament-state";

export const dynamic = 'force-dynamic';

export default async function MenuPage() {
  const [profile, team, tournamentStatus] = await Promise.all([
    getProfile(),
    getUserTeam(),
    getTournamentStatus(),
  ]);

  return (
    <MenuContent
      profile={profile ? {
        id: profile.id,
        display_name: profile.display_name,
        email: profile.email,
        is_admin: profile.is_admin,
      } : null}
      team={team}
      isTournamentLive={isTournamentLive(tournamentStatus.eventDate)}
      scheduledEventDate={tournamentStatus.eventDate}
    />
  );
}
