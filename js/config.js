/* Site settings. Change claimUrl to point the "Claim your listing" buttons somewhere else
   (for example a HubSpot form or a sales page). The business name and pin are added as
   query parameters (?business=...&pin=...&id=...). */
window.HB_CONFIG = {
  claimUrl: "advertise/claim/",
  contactEmail: "tourholdenbeach@gmail.com",
  seashellsApiUrl: "https://hb-seashells-api.tourholdenbeach.workers.dev",
  /* Free beach wheelchair loaner (wheelchairs that roll on sand). Fill in name and phone (note is optional, for example
     "Call at least a day ahead") and the "Need a beach wheelchair?" choice appears in the Near Me / Near My Beach House
     pop-up whenever the ADA Parking layer is on. While name or phone is empty, the choice stays hidden. */
  beachWheelchair: { name: "", phone: "", note: "" }
};
