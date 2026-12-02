// Gives each browser a stable ID, used for the "registered devices" rule
export const getDeviceId = (): string => {
  let id = localStorage.getItem("deviceId");
  if (!id) {
    id = crypto.randomUUID();
    localStorage.setItem("deviceId", id);
  }
  return id;
};