import { useQuery } from "@tanstack/vue-query";
import { ADMIN_QUERY_KEY } from "api/query-key";
import { computed } from "vue";
import { adminService } from "../../api";
import { REFRESH_INTERVAL } from "../../constants/refresh-interval";
import { normalizeAdminData } from "./utils";

export function useAdminDesk() {
  const query = useQuery({
    queryKey: [ADMIN_QUERY_KEY.DESK],
    queryFn: async () => {
      const [desk, analytics] = await Promise.all([adminService.Desk(), adminService.Analytics()]);
      return { desk, analytics };
    },
    staleTime: REFRESH_INTERVAL,
    refetchInterval: REFRESH_INTERVAL,
  });
  const data = computed(() => normalizeAdminData(query.data.value));
  return { ...query, data };
}