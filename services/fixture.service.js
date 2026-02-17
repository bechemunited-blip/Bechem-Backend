// services/fixture.service.js - BUFC Backend
// Ghana Premier League fixture service with API integration
"use strict";

const { MoleculerClientError } = require("moleculer").Errors;
const axios = require("axios");

module.exports = {
  name: "fixture",

  /**
   * Service settings
   */
  settings: {
    // Ghana Premier League API Configuration
    apiBaseUrl: "https://livescore-api.com/api-client",
    apiKey: process.env.LIVESCORE_API_KEY || "",
    apiSecret: process.env.LIVESCORE_API_SECRET || "",
    competitionId: parseInt(process.env.GPL_COMPETITION_ID) || 86, // GPL ID

    // Cache TTLs (Time To Live in seconds)
    cacheTTL: {
      upcoming: 3600, // 1 hour for upcoming fixtures
      results: 7200, // 2 hours for past results
      table: 1800, // 30 minutes for league table
      live: 60, // 1 minute for live matches
    },

    // Team ID for Bechem United (to filter specific team data)
    bechemTeamId: process.env.BECHEM_TEAM_ID || null,
  },

  /**
   * Service actions
   */
  actions: {
    // ═══════════════════════════════════════════════
    // GET UPCOMING FIXTURES
    // ═══════════════════════════════════════════════

    /**
     * Fetch upcoming fixtures from GPL API
     * PUBLIC - Cached for 1 hour
     */
    getUpcoming: {
      rest: "GET /upcoming",
      params: {
        limit: { type: "number", integer: true, min: 1, max: 50, default: 10, optional: true, convert: true },
        bechemOnly: { type: "boolean", default: false, optional: true, convert: true },
      },
      cache: {
        keys: ["limit", "bechemOnly"],
        ttl: 3600, // 1 hour cache
      },
      async handler(ctx) {
        const { limit, bechemOnly } = ctx.params;

        try {
          this.logger.info(`Fetching upcoming fixtures (limit: ${limit}, bechemOnly: ${bechemOnly})`);

                // Decide if we need a teamId
          const teamId = bechemOnly ? this.settings.bechemTeamId : null;

          const endpoint = "fixtures/list.json";
          const params = {
            competition_id: this.settings.competitionId,
            from: this.getTodayDate(),
            to: this.getDateInDays(90),
            ...(teamId ? { team_id: teamId } : {})
          };

          const response = await this.fetchFromAPI(endpoint, params);

          let fixtures = this.formatFixtures(response);

          // Filter for Bechem United only if requested
          if (bechemOnly && this.settings.bechemTeamId) {
            fixtures = fixtures.filter(
              (f) =>
                f.homeTeamId === this.settings.bechemTeamId ||
                f.awayTeamId === this.settings.bechemTeamId
            );
          }

          // Apply limit
          fixtures = fixtures.slice(0, limit);

          return {
            success: true,
            data: fixtures,
            count: fixtures.length,
            cached: true,
            lastUpdated: new Date().toISOString(),
          };
        } catch (error) {
          this.logger.error("Failed to fetch upcoming fixtures:", error);
          return this.handleAPIError(error, "upcoming fixtures");
        }
      },
    },

    // ═══════════════════════════════════════════════
    // GET PAST RESULTS
    // ═══════════════════════════════════════════════

    /**
     * Fetch past match results from GPL API
     * PUBLIC - Cached for 2 hours
     */
    getResults: {
      rest: "GET /results",
      params: {
        limit: { type: "number", integer: true, min: 1, max: 50, default: 10, optional: true, convert: true },
        bechemOnly: { type: "boolean", default: false, optional: true, convert: true },
      },
      cache: {
        keys: ["limit", "bechemOnly"],
        ttl: 7200, // 2 hours cache
      },
      async handler(ctx) {
        const { limit, bechemOnly } = ctx.params;

        try {
          this.logger.info(`Fetching match results (limit: ${limit}, bechemOnly: ${bechemOnly})`);

          const teamId = bechemOnly ? this.settings.bechemTeamId : null;

          const endpoint = "matches/history.json"; 
          const params = {
            competition_id: this.settings.competitionId,
            from: this.getDateInDays(-90), // last 90 days
            to: this.getTodayDate(),
            ...(teamId ? { team_id: teamId } : {}) // add team_id only if needed
          };

          const response = await this.fetchFromAPI(endpoint, params);

          let results = this.formatResults(response);

          // Filter for Bechem United only if requested
          if (bechemOnly && this.settings.bechemTeamId) {
            results = results.filter(
              (r) =>
                r.homeTeamId === this.settings.bechemTeamId ||
                r.awayTeamId === this.settings.bechemTeamId
            );
          }

          // Apply limit
          results = results.slice(0, limit);

          return {
            success: true,
            data: results,
            count: results.length,
            cached: true,
            lastUpdated: new Date().toISOString(),
          };
        } catch (error) {
          this.logger.error("Failed to fetch results:", error);
          return this.handleAPIError(error, "match results");
        }
      },
    },

    // ═══════════════════════════════════════════════
    // GET LEAGUE TABLE
    // ═══════════════════════════════════════════════

    /**
     * Fetch current league standings from GPL API
     * PUBLIC - Cached for 30 minutes
     */
    getLeagueTable: {
      rest: "GET /table",
      cache: {
        keys: [],
        ttl: 1800, // 30 minutes cache
      },
      async handler(ctx) {
        try {
          this.logger.info("Fetching league table");

          const response = await this.fetchFromAPI("standings/live.json", {
            competition_id: this.settings.competitionId,
          });

          const standings = this.formatStandings(response);

          return {
            success: true,
            data: standings,
            competition: "Ghana Premier League",
            season: this.getCurrentSeason(),
            cached: true,
            lastUpdated: new Date().toISOString(),
          };
        } catch (error) {
          this.logger.error("Failed to fetch league table:", error);
          return this.handleAPIError(error, "league table");
        }
      },
    },

    // ═══════════════════════════════════════════════
    // GET LIVE MATCHES
    // ═══════════════════════════════════════════════

    /**
     * Fetch live/ongoing matches
     * PUBLIC - Cached for 1 minute
     */
    getLive: {
      rest: "GET /live",
      cache: {
        keys: [],
        ttl: 60, // 1 minute cache for live updates
      },
      async handler(ctx) {
        try {
          this.logger.info("Fetching live matches");

          const response = await this.fetchFromAPI("matches/live.json", {
            competition_id: this.settings.competitionId,
          });

          const liveMatches = this.formatLiveMatches(response);

          return {
            success: true,
            data: liveMatches,
            count: liveMatches.length,
            isLive: true,
            lastUpdated: new Date().toISOString(),
          };
        } catch (error) {
          this.logger.error("Failed to fetch live matches:", error);
          return this.handleAPIError(error, "live matches");
        }
      },
    },

    // ═══════════════════════════════════════════════
    // GET SINGLE MATCH
    // ═══════════════════════════════════════════════

    /**
     * Fetch details for a specific match
     * PUBLIC - Cached for 5 minutes
     */
    getMatch: {
      rest: "GET /match/:matchId",
      params: {
        matchId: { type: "string" },
      },
      cache: {
        keys: ["matchId"],
        ttl: 300, // 5 minutes cache
      },
      async handler(ctx) {
        const { matchId } = ctx.params;

        try {
          this.logger.info(`Fetching match details for ${matchId}`);

          const response = await this.fetchFromAPI(`matches/events.json`, {
            match_id: matchId,
          });

          const match = this.formatSingleMatch(response);

          return {
            success: true,
            data: match,
            lastUpdated: new Date().toISOString(),
          };
        } catch (error) {
          this.logger.error(`Failed to fetch match ${matchId}:`, error);
          return this.handleAPIError(error, "match details");
        }
      },
    },

    // ═══════════════════════════════════════════════
    // ADMIN: SYNC/REFRESH CACHE
    // ═══════════════════════════════════════════════

    /**
     * Manually trigger cache refresh
     * ADMIN ONLY
     */
    sync: {
      rest: "POST /sync",
      async handler(ctx) {
        // Check if user is admin
        if (!ctx.meta.user || ctx.meta.user.userType !== "admin") {
          throw new MoleculerClientError(
            "Access denied. Admin privileges required.",
            403,
            "FORBIDDEN"
          );
        }

        try {
          // Clear all fixture-related cache
          await this.broker.cacher?.clean("fixture.**");

          this.logger.info("✅ Fixture cache cleared successfully");

          return {
            success: true,
            message: "Fixture cache cleared. Next requests will fetch fresh data.",
            timestamp: new Date().toISOString(),
          };
        } catch (error) {
          this.logger.error("Failed to clear cache:", error);
          throw new MoleculerClientError(
            "Failed to sync fixtures",
            500,
            "SYNC_FAILED",
            { error: error.message }
          );
        }
      },
    },

    // ═══════════════════════════════════════════════
    // HEALTH CHECK
    // ═══════════════════════════════════════════════

    /**
     * Check API connectivity
     * ADMIN ONLY
     */
    checkAPI: {
      rest: "GET /health",
      async handler(ctx) {
        // Check if user is admin
        if (!ctx.meta.user || ctx.meta.user.userType !== "admin") {
          throw new MoleculerClientError(
            "Access denied. Admin privileges required.",
            403,
            "FORBIDDEN"
          );
        }

        try {
          // Test API connectivity
          const response = await this.fetchFromAPI("competitions/list.json", {});

          return {
            success: true,
            message: "GPL API is reachable",
            apiStatus: "online",
            timestamp: new Date().toISOString(),
          };
        } catch (error) {
          return {
            success: false,
            message: "GPL API is unreachable",
            apiStatus: "offline",
            error: error.message,
            timestamp: new Date().toISOString(),
          };
        }
      },
    },
  },

  /**
   * Service methods
   */
  methods: {
    /**
     * Fetch data from Live-Score API
     */
    async fetchFromAPI(endpoint, params = {}) {
      if (!this.settings.apiKey || !this.settings.apiSecret) {
        throw new Error(
          "GPL API credentials not configured. Please set LIVESCORE_API_KEY and LIVESCORE_API_SECRET"
        );
      }

      const queryParams = {
        ...params,
        key: this.settings.apiKey,
        secret: this.settings.apiSecret,
      };

      try {
        const url = `${this.settings.apiBaseUrl}/${endpoint}`;
        this.logger.debug(`Calling GPL API: ${url}`);

        const response = await axios.get(url, {
          params: queryParams,
          timeout: 10000, // 10 seconds timeout
        });

        return response.data;
      } catch (error) {
        this.logger.error("GPL API request failed:", error.message);
        throw error;
      }
    },

    /**
     * Format fixtures response from API
     * API structure: { data: { fixtures: [{ home: {...}, away: {...}, ...}] } }
     */
    formatFixtures(apiResponse) {
      if (!apiResponse?.data?.fixtures || !Array.isArray(apiResponse.data.fixtures)) {
        this.logger.warn("No fixtures found in API response");
        return [];
      }

      return apiResponse.data.fixtures.map((fixture) => ({
        id: fixture.id,
        homeTeam: fixture.home?.name || "TBA",
        homeTeamId: fixture.home?.id || null,
        homeTeamLogo: fixture.home?.logo || null,
        awayTeam: fixture.away?.name || "TBA",
        awayTeamId: fixture.away?.id || null,
        awayTeamLogo: fixture.away?.logo || null,
        scheduledTime: fixture.date,
        time: fixture.time || null,
        venue: fixture.location || "TBA",
        competition: "Ghana Premier League",
        status: "scheduled",
        round: fixture.round || null,
      }));
    },

    /**
     * Format results response from API
     * API returns: status as "FINISHED" (uppercase) and scores in match.scores.ft_score
     */
    formatResults(apiResponse) {
      if (!apiResponse?.data?.match || !Array.isArray(apiResponse.data.match)) {
        this.logger.warn("No matches found in API response");
        return [];
      }

      return apiResponse.data.match
        .filter((match) => {
          // API returns "FINISHED" in uppercase
          return match.status === "FINISHED" || match.status === "finished";
        })
        .map((match) => {
          // Parse ft_score (format: "3 - 0")
          let homeScore = 0;
          let awayScore = 0;
          
          if (match.scores && match.scores.ft_score) {
            const scores = match.scores.ft_score.split(" - ");
            homeScore = parseInt(scores[0]) || 0;
            awayScore = parseInt(scores[1]) || 0;
          }

          return {
            id: match.id,
            homeTeam: match.home?.name || "TBA",
            homeTeamId: match.home?.id || null,
            homeTeamLogo: match.home?.logo || null,
            homeScore,
            awayTeam: match.away?.name || "TBA",
            awayTeamId: match.away?.id || null,
            awayTeamLogo: match.away?.logo || null,
            awayScore,
            fullTimeScore: match.scores?.ft_score || null,
            halfTimeScore: match.scores?.ht_score || null,
            matchDate: match.date,
            venue: match.location || "N/A",
            competition: "Ghana Premier League",
            status: "finished",
            round: match.round || null,
          };
        });
    },

    /**
     * Format league standings from API
     */
    formatStandings(apiResponse) {
      if (!apiResponse?.data?.competition) {
        return [];
      }

      return apiResponse.data.competition.map((team) => ({
        position: team.position,
        teamName: team.name,
        teamId: team.id,
        played: team.played || 0,
        won: team.won || 0,
        drawn: team.drawn || 0,
        lost: team.lost || 0,
        goalsFor: team.goals_for || 0,
        goalsAgainst: team.goals_against || 0,
        goalDifference: team.goal_difference || 0,
        points: team.points || 0,
        form: team.form || null, // Recent form (e.g., "WWDLL")
      }));
    },

    /**
     * Format live matches from API
     * API structure: { data: { match: [{ home: {...}, away: {...}, scores: {...}, ...}] } }
     */
    formatLiveMatches(apiResponse) {
      if (!apiResponse?.data?.match || !Array.isArray(apiResponse.data.match)) {
        this.logger.warn("No live matches found");
        return [];
      }

      return apiResponse.data.match.map((match) => {
        // Parse live score if available
        let homeScore = 0;
        let awayScore = 0;
        
        if (match.scores && match.scores.score) {
          const scores = match.scores.score.split(" - ");
          homeScore = parseInt(scores[0]) || 0;
          awayScore = parseInt(scores[1]) || 0;
        }

        return {
          id: match.id,
          homeTeam: match.home?.name || "TBA",
          homeTeamId: match.home?.id || null,
          homeTeamLogo: match.home?.logo || null,
          homeScore,
          awayTeam: match.away?.name || "TBA",
          awayTeamId: match.away?.id || null,
          awayTeamLogo: match.away?.logo || null,
          awayScore,
          status: "live",
          minute: match.time || "0'",
          venue: match.location || "N/A",
          competition: "Ghana Premier League",
        };
      });
    },

    /**
     * Format single match details
     * API structure: { data: { match: { home: {...}, away: {...}, scores: {...}, ...} } }
     */
    formatSingleMatch(apiResponse) {
      const match = apiResponse?.data?.match;
      if (!match) throw new Error("Match not found");

      let homeScore = null, awayScore = null;
      let fullTimeScore = null, halfTimeScore = null;

      if (match.scores) {
        if (match.scores.score) {
          const scores = match.scores.score.split(" - ");
          homeScore = parseInt(scores[0]) || 0;
          awayScore = parseInt(scores[1]) || 0;
        }
        fullTimeScore = match.scores.ft_score || null;
        halfTimeScore = match.scores.ht_score || null;
      }

      return {
        id: match.id,
        homeTeam: match.home?.name || "TBA",
        homeTeamId: match.home?.id || null,
        homeTeamLogo: match.home?.logo || null,
        homeScore,
        awayTeam: match.away?.name || "TBA",
        awayTeamId: match.away?.id || null,
        awayTeamLogo: match.away?.logo || null,
        awayScore,
        fullTimeScore,
        halfTimeScore,
        scheduledDate: match.date,
        scheduledTime: match.scheduled || null,
        status: match.status,
        venue: match.location || "TBA",
        competition: match.competition?.name || "Unknown Competition",
        events: apiResponse.data.event || [],
        outcomes: match.outcomes || null,
      };
},

    /**
     * Handle API errors gracefully
     */
    handleAPIError(error, context) {
      const isNetworkError = error.code === "ECONNREFUSED" || error.code === "ETIMEDOUT";
      const isAuthError = error.response?.status === 401 || error.response?.status === 403;

      if (isNetworkError) {
        this.logger.warn(`GPL API is unreachable for ${context}`);
        return {
          success: false,
          message: "Unable to fetch data from GPL API. Please try again later.",
          error: "API_UNREACHABLE",
          data: [],
        };
      }

      if (isAuthError) {
        this.logger.error("GPL API authentication failed - check credentials");
        return {
          success: false,
          message: "API authentication failed. Please contact support.",
          error: "API_AUTH_FAILED",
          data: [],
        };
      }

      // Generic error
      return {
        success: false,
        message: `Failed to fetch ${context}`,
        error: error.message || "UNKNOWN_ERROR",
        data: [],
      };
    },

    /**
     * Get today's date in YYYY-MM-DD format
     */
    getTodayDate() {
      return new Date().toISOString().split("T")[0];
    },

    /**
     * Get date N days from today in YYYY-MM-DD format
     */
    getDateInDays(days) {
      const date = new Date();
      date.setDate(date.getDate() + days);
      return date.toISOString().split("T")[0];
    },

    /**
     * Get current season (year-based)
     */
    getCurrentSeason() {
      const year = new Date().getFullYear();
      return `${year}/${year + 1}`;
    },
  },

  /**
   * Service lifecycle
   */
  started() {
    this.logger.info("=" .repeat(60));
    this.logger.info("⚽ Fixture Service Started - GPL API Integration");
    this.logger.info("=" .repeat(60));
    this.logger.info(`API Base URL: ${this.settings.apiBaseUrl}`);
    this.logger.info(`Competition ID: ${this.settings.competitionId} (Ghana Premier League)`);
    this.logger.info(`API Key: ${this.settings.apiKey ? "✅ Configured" : "❌ Missing"}`);
    this.logger.info(`API Secret: ${this.settings.apiSecret ? "✅ Configured" : "❌ Missing"}`);
    this.logger.info("Cache TTLs:");
    this.logger.info(`  - Upcoming: ${this.settings.cacheTTL.upcoming}s (1 hour)`);
    this.logger.info(`  - Results: ${this.settings.cacheTTL.results}s (2 hours)`);
    this.logger.info(`  - Table: ${this.settings.cacheTTL.table}s (30 min)`);
    this.logger.info(`  - Live: ${this.settings.cacheTTL.live}s (1 min)`);
    this.logger.info("=" .repeat(60));
  },
};
