export const THEME_STORAGE_KEY = "opencalory-theme";

// Runs before first paint so a saved light theme never flashes dark
export const THEME_BOOT_SCRIPT = `(function(){try{var t=localStorage.getItem("${THEME_STORAGE_KEY}");var light=t==="light"||(t==="system"&&!matchMedia("(prefers-color-scheme: dark)").matches);if(light){var c=document.documentElement.classList;c.remove("dark");c.add("light");}}catch(e){}})();`;
