"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { createClientId } from "@/lib/client-id";
import { createEmptyWorkspace } from "@/lib/workspace-defaults";

const DataContext = createContext(null);

function getResponseError(result, fallback) {
  return result?.error || fallback;
}

export function AppProvider({ children, user }) {
  const [data, setData] = useState(null);
  const [ready, setReady] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [saveError, setSaveError] = useState("");
  const operationQueue = useRef(Promise.resolve());

  const loadWorkspace = useCallback(async (showLoading = true) => {
    if (showLoading) setReady(false);
    try {
      const response = await fetch("/api/workspace", { cache: "no-store" });
      const result = await response.json();
      if (!response.ok) throw new Error(getResponseError(result, "Workspace data could not be loaded."));
      if (!result.data) throw new Error("The workspace API returned no database data.");
      setLoadError("");
      setData({ ...createEmptyWorkspace(), ...result.data });
      if (showLoading) setReady(true);
    } catch (error) {
      setLoadError(error.message || "Workspace data could not be loaded.");
      if (showLoading) setReady(true);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => loadWorkspace(), 0);
    return () => window.clearTimeout(timer);
  }, [loadWorkspace]);

  function queueOperation(operation) {
    const pending = operationQueue.current.then(operation, operation);
    operationQueue.current = pending.then(() => undefined, () => undefined);
    return pending;
  }

  function persist(action, payload) {
    return queueOperation(async () => {
      try {
        const response = await fetch("/api/workspace", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action, payload }),
        });
        const result = await response.json();
        if (!response.ok) throw new Error(getResponseError(result, "The change could not be saved."));
        setSaveError(result.warning || "");
        await loadWorkspace(false);
        return true;
      } catch (error) {
        setSaveError(error.message || "The change could not be saved to MongoDB.");
        return false;
      }
    });
  }

  function updateEmployee(id, changes) { return persist("employee.update", { id, changes }); }
  function updateOwnPreferences(id, changes) { return persist("employee.preferences.update", { id, changes }); }
  function addAssignment(assignment) { return persist("assignment.create", assignment); }
  function addAvailability(item) { return persist("availability.create", item); }
  function addHoliday(holiday) { return persist("holiday.create", holiday); }
  function updateWorkingRule(brandId, changes) { return persist("rule.update", { brandId, changes }); }
  function updateLeave(id, status) { return persist("leave.update", { id, status }); }
  function requestLeave(leave) { return persist("leave.create", leave); }
  function saveRoster(roster) { return persist("roster.save", roster); }
  function addBrand(brand) { return persist("brand.create", brand); }
  function addPod(pod) { return persist("pod.create", pod); }
  function addProcess(process) { return persist("process.create", process); }
  function reportConflict(report) { return persist("conflict.report", report); }
  function resolveConflict(id) { return persist("conflict.resolve", { id }); }
  function resolveRosterConflict(payload) {
    return queueOperation(async () => {
      try {
        const response = await fetch("/api/conflicts", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || "The conflict could not be resolved.");
        setSaveError("");
        await loadWorkspace(false);
        return true;
      } catch (error) {
        setSaveError(error.message || "The conflict could not be resolved.");
        return false;
      }
    });
  }

  async function publishRoster(roster) {
    return persist("roster.save", { ...roster, status: "Published" });
  }

  function addAuditLog(action, detail) {
    return persist("audit.create", {
      id: createClientId("audit"),
      action,
      detail,
    });
  }

  function generateMonthlyRoster(year, month, mode = "generate") {
    return queueOperation(async () => {
      try {
        const response = await fetch("/api/roster/generate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ year, month, mode }),
        });
        const result = await response.json();
        if (!response.ok) throw new Error(getResponseError(result, "The roster could not be generated."));
        setSaveError("");
        await loadWorkspace(false);
        return result;
      } catch (error) {
        setSaveError(error.message || "The roster could not be generated.");
        throw error;
      }
    });
  }

  function recalculateRosterConflicts() {
    return queueOperation(async () => {
      try {
        const response = await fetch("/api/conflicts/recalculate", { method: "POST" });
        const result = await response.json();
        if (!response.ok) throw new Error(getResponseError(result, "Roster conflicts could not be recalculated."));
        setSaveError("");
        await loadWorkspace(false);
        return result.validation;
      } catch (error) {
        setSaveError(error.message || "Roster conflicts could not be recalculated.");
        throw error;
      }
    });
  }

  const value = {
    data: data || createEmptyWorkspace(),
    user,
    ready,
    loadError,
    loadWorkspace,
    saveError,
    updateEmployee,
    updateOwnPreferences,
    addAssignment,
    addAvailability,
    addHoliday,
    updateWorkingRule,
    addBrand,
    addPod,
    addProcess,
    reportConflict,
    resolveConflict,
    resolveRosterConflict,
    updateLeave,
    requestLeave,
    saveRoster,
    publishRoster,
    addAuditLog,
    generateMonthlyRoster,
    recalculateRosterConflicts,
  };

  return (
    <DataContext.Provider value={value}>
      {!ready ? <div className="workspace-loading"><span className="brand-mark">d</span><p>Loading your workspace…</p></div>
        : loadError ? <div className="workspace-loading" role="alert"><strong>Workspace unavailable</strong><p>{loadError}</p><button className="button button-secondary" onClick={loadWorkspace}>Try again</button></div>
          : children}
    </DataContext.Provider>
  );
}

export function useAppData() {
  const value = useContext(DataContext);
  if (!value) throw new Error("useAppData must be used inside AppProvider");
  return value;
}
