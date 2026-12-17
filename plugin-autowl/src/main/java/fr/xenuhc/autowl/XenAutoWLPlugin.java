package fr.xenuhc.autowl;

import org.bukkit.Bukkit;
import org.bukkit.command.Command;
import org.bukkit.command.CommandExecutor;
import org.bukkit.command.CommandSender;
import org.bukkit.entity.Player;
import org.bukkit.plugin.java.JavaPlugin;
import org.bukkit.scheduler.BukkitTask;

import java.io.InputStream;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

public class XenAutoWLPlugin extends JavaPlugin implements CommandExecutor {

    private static final Pattern WHITELIST_ARRAY = Pattern.compile("\"whitelist\"\\s*:\\s*\\[(.*?)]", Pattern.DOTALL);
    private static final Pattern STRING_TOKEN = Pattern.compile("\"([A-Za-z0-9_]{1,16})\"");
    // Réponse du bot : quelques Ko au plus. Au-delà, on arrête de lire (serveur mal réglé ou malveillant).
    private static final int TAILLE_MAX = 256 * 1024;

    private volatile String activeCode = null;
    private BukkitTask pollTask = null;
    private final Map<String, String> managed = new ConcurrentHashMap<>();

    @Override
    public void onEnable() {
        saveDefaultConfig();
        if (getCommand("wl") != null) {
            getCommand("wl").setExecutor(this);
        }
        getLogger().info("XenAutoWL activé. Utilise /wl setup <code> en jeu.");
    }

    @Override
    public void onDisable() {
        stopPolling();
    }

    private boolean hasPerm(CommandSender sender) {
        if (sender.isOp()) return true;
        String perm = getConfig().getString("permission", "*");
        if ("*".equals(perm)) return sender.isOp();
        return sender.hasPermission(perm);
    }

    @Override
    public boolean onCommand(CommandSender sender, Command command, String label, String[] args) {
        if (!hasPerm(sender)) return true;

        if (args.length < 2 || !"setup".equalsIgnoreCase(args[0])) {
            sendHelp(sender);
            return true;
        }

        String sub = args[1];
        if ("help".equalsIgnoreCase(sub)) {
            sendHelp(sender);
            return true;
        }
        if ("reload".equalsIgnoreCase(sub)) {
            reloadConfig();
            sender.sendMessage(msg("reloaded", "§6[XenAutoWL] §aConfiguration rechargée."));
            return true;
        }
        if ("stop".equalsIgnoreCase(sub)) {
            if (activeCode == null) {
                sender.sendMessage(msg("already_stopped", "§6[XenAutoWL] §fDéjà arrêté."));
            } else {
                // Les joueurs ajoutés par le plugin sortent de la whitelist : ils ne restent pas pour la partie suivante.
                applyDiff(Collections.<String, String>emptyMap());
                stopPolling();
                sender.sendMessage(msg("stopped", "§6[XenAutoWL] §fWhitelist automatique arrêtée."));
            }
            return true;
        }
        if ("status".equalsIgnoreCase(sub)) {
            if (activeCode == null) {
                sender.sendMessage("§6[XenAutoWL] §fInactif.");
            } else {
                sender.sendMessage("§6[XenAutoWL] §fActif sur §e" + activeCode + "§f (" + managed.size() + (managed.size() > 1 ? " joueurs synchronisés)." : " joueur synchronisé)."));
            }
            return true;
        }

        String key = getConfig().getString("api_key", "").trim();
        if (key.isEmpty()) {
            sender.sendMessage(msg("no_key", "§6[XenAutoWL] §cAucune clé API configurée."));
            return true;
        }
        if (!adresseSure(getConfig().getString("api_url", ""))) {
            sender.sendMessage("§6[XenAutoWL] §capi_url doit commencer par https:// : la clé API ne doit jamais circuler en clair.");
            return true;
        }

        startPolling(sub.trim().toUpperCase(), sender);
        return true;
    }

    // La clé part dans chaque requête : https obligatoire (http seulement vers la machine elle-même, pour les essais).
    private static boolean adresseSure(String url) {
        String u = url == null ? "" : url.trim().toLowerCase(Locale.ROOT);
        return u.startsWith("https://") || u.startsWith("http://localhost") || u.startsWith("http://127.0.0.1");
    }

    private void sendHelp(CommandSender sender) {
        sender.sendMessage("§6[XenAutoWL] §fCommandes :");
        sender.sendMessage(" §6/wl setup <code> §f: lier à une partie XenBot");
        sender.sendMessage(" §6/wl setup stop §f: arrêter la synchronisation");
        sender.sendMessage(" §6/wl setup status §f: état actuel");
        sender.sendMessage(" §6/wl setup reload §f: recharger config.yml");
    }

    private String msg(String key, String fallback) {
        return getConfig().getString("messages." + key, fallback);
    }

    private void startPolling(String code, CommandSender initiator) {
        stopPolling();
        activeCode = code;
        managed.clear();
        int seconds = Math.max(3, getConfig().getInt("poll_seconds", 5));

        pollTask = Bukkit.getScheduler().runTaskTimerAsynchronously(this, new Runnable() {
            private boolean announced = false;

            @Override
            public void run() {
                if (!code.equals(activeCode)) return;
                try {
                    String apiUrl = getConfig().getString("api_url", "").trim().replaceAll("/+$", "");
                    if (!adresseSure(apiUrl)) return;
                    String apiKey = getConfig().getString("api_key", "").trim();
                    List<String> onlineNames = new ArrayList<>();
                    for (Player p : Bukkit.getOnlinePlayers()) {
                        onlineNames.add(p.getName());
                    }
                    String playersParam = URLEncoder.encode(String.join(",", onlineNames), "UTF-8");
                    URL url = new URL(apiUrl + "/api/v1/games/" + URLEncoder.encode(code, "UTF-8") + "/autowhitelist?players=" + playersParam);
                    HttpURLConnection conn = (HttpURLConnection) url.openConnection();
                    conn.setRequestMethod("GET");
                    // Pas de redirection : elle pourrait envoyer la clé API à un autre serveur.
                    conn.setInstanceFollowRedirects(false);
                    conn.setConnectTimeout(4000);
                    conn.setReadTimeout(4000);
                    conn.setRequestProperty("Authorization", "Bearer " + apiKey);
                    conn.setRequestProperty("Accept", "application/json");

                    int status = conn.getResponseCode();
                    if (status == 401 || status == 403) {
                        Bukkit.getScheduler().runTask(XenAutoWLPlugin.this, () -> {
                            if (initiator != null) initiator.sendMessage(msg("invalid_key", "§cClé API invalide."));
                            stopPolling();
                        });
                        return;
                    }
                    if (status == 404) {
                        Bukkit.getScheduler().runTask(XenAutoWLPlugin.this, () -> {
                            if (initiator != null) initiator.sendMessage(msg("not_found", "§cPartie introuvable."));
                            stopPolling();
                        });
                        return;
                    }
                    if (status != 200) return;

                    String body = readStream(conn.getInputStream());
                    Map<String, String> target = parseWhitelist(body);
                    if (!announced) {
                        announced = true;
                        Bukkit.getScheduler().runTask(XenAutoWLPlugin.this, () -> {
                            if (initiator != null) initiator.sendMessage(msg("started", "§aActivé.").replace("<code>", code));
                        });
                    }
                    // Appliqué sur le fil principal, et seulement si la partie est toujours suivie : un /wl setup stop
                    // passé entre-temps n'est pas défait par une synchronisation qui était déjà en route.
                    Bukkit.getScheduler().runTask(XenAutoWLPlugin.this, () -> {
                        if (code.equals(activeCode)) applyDiff(target);
                    });
                } catch (Exception ex) {
                    if (getConfig().getBoolean("debug", false)) {
                        getLogger().warning("Erreur sync AutoWL : " + ex.getMessage());
                    }
                }
            }
        }, 0L, seconds * 20L);
    }

    // Toujours appelé sur le fil principal (commande ou tâche planifiée) : managed n'est jamais modifié en parallèle.
    private void applyDiff(final Map<String, String> target) {
        final List<String> toAdd = new ArrayList<>();
        final List<String> toRemove = new ArrayList<>();

        for (Map.Entry<String, String> e : target.entrySet()) {
            if (!managed.containsKey(e.getKey())) toAdd.add(e.getValue());
        }
        for (Map.Entry<String, String> e : managed.entrySet()) {
            if (!target.containsKey(e.getKey())) toRemove.add(e.getValue());
        }
        if (toAdd.isEmpty() && toRemove.isEmpty()) return;

        managed.clear();
        managed.putAll(target);

        {
            String addCmd = getConfig().getString("commands.add", "whitelist add <player>").replaceFirst("^/", "");
            String remCmd = getConfig().getString("commands.remove", "whitelist remove <player>").replaceFirst("^/", "");
            boolean debug = getConfig().getBoolean("debug", false);

            for (String p : toAdd) {
                String cmd = addCmd.replace("<player>", p);
                Bukkit.dispatchCommand(Bukkit.getConsoleSender(), cmd);
                if (debug) getLogger().info("[AutoWL] + " + p);
            }
            for (String p : toRemove) {
                String cmd = remCmd.replace("<player>", p);
                Bukkit.dispatchCommand(Bukkit.getConsoleSender(), cmd);
                if (debug) getLogger().info("[AutoWL] - " + p);
            }
        }
    }

    private Map<String, String> parseWhitelist(String json) {
        Map<String, String> result = new LinkedHashMap<>();
        Matcher arr = WHITELIST_ARRAY.matcher(json);
        if (!arr.find()) return result;
        Matcher tok = STRING_TOKEN.matcher(arr.group(1));
        while (tok.find()) {
            String name = tok.group(1);
            result.put(name.toLowerCase(), name);
        }
        return result;
    }

    private String readStream(InputStream in) throws Exception {
        StringBuilder sb = new StringBuilder();
        char[] buf = new char[8192];
        try (InputStreamReader r = new InputStreamReader(in, StandardCharsets.UTF_8)) {
            int n;
            while ((n = r.read(buf)) != -1) {
                if (sb.length() + n > TAILLE_MAX) throw new IllegalStateException("Réponse trop longue");
                sb.append(buf, 0, n);
            }
        }
        return sb.toString();
    }

    private void stopPolling() {
        activeCode = null;
        if (pollTask != null) {
            pollTask.cancel();
            pollTask = null;
        }
        managed.clear();
    }
}
