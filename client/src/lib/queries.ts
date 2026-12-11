import { useQuery } from "@tanstack/react-query";
import { useParams } from "react-router-dom";
import { getElection, getElections } from "../api/catalog";

export const useElections = () => useQuery({ queryKey: ["elections"], queryFn: getElections });

export function useElection() {
  const { id = "" } = useParams();
  return useQuery({ queryKey: ["elections", id], queryFn: () => getElection(id) });
}
