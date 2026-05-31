require("dotenv").config();

const express = require("express");
const axios = require("axios");
const cors = require("cors");

const app = express();

app.use(cors());
app.use(express.json());

const {
  PORT,
  MYOB_CLIENT_ID,
  MYOB_CLIENT_SECRET,
  MYOB_REDIRECT_URI,
  MYOB_SCOPES,
  MYOB_API_URL,
} = process.env;

/**
 * =========================================
 * GLOBAL CONNECTION STORE
 * =========================================
 *
 * Replace this later with DB JSONB storage
 */
let MYOB_CONNECTION = null;

/**
 * =========================================
 * HELPER
 * COMMON HEADERS
 * =========================================
 */
function getHeaders() {
  return {
    Authorization: `Bearer ${MYOB_CONNECTION.access_token}`,
    "x-myobapi-key": MYOB_CLIENT_ID,
    "x-myobapi-version": "v2",
    Accept: "application/json",
    "Content-Type": "application/json",
    "Accept-Encoding": "gzip,deflate",
  };
}

/**
 * =========================================
 * HELPER
 * REFRESH TOKEN
 * =========================================
 */
async function refreshAccessToken() {
  try {
    console.log("REFRESHING ACCESS TOKEN");

    const response = await axios.post(
      "https://secure.myob.com/oauth2/v1/authorize",
      new URLSearchParams({
        client_id: MYOB_CLIENT_ID,
        client_secret: MYOB_CLIENT_SECRET,
        refresh_token: MYOB_CONNECTION.refresh_token,
        grant_type: "refresh_token",
      }),
      {
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
        },
      }
    );

    /**
     * IMPORTANT
     * SAVE NEW TOKENS
     */
    MYOB_CONNECTION = {
      ...MYOB_CONNECTION,
      ...response.data,
    };

    console.log("TOKEN REFRESH SUCCESS");

    return response.data;
  } catch (err) {
    console.error(
      "TOKEN REFRESH FAILED:",
      err.response?.data || err.message
    );

    throw err;
  }
}

/**
 * =========================================
 * HELPER
 * AUTO RETRY REQUEST
 * =========================================
 */
async function makeMyobRequest(requestFn) {
  try {
    return await requestFn();
  } catch (err) {
    const myobError =
      err.response?.data?.Errors?.[0]?.Name;

    /**
    /**
     * TOKEN INVALID
     */
    if (myobError === "OAuthTokenIsInvalid") {
      console.log("TOKEN INVALID -> REFRESHING");

      await refreshAccessToken();

      /**
       * RETRY REQUEST
       */
      return await requestFn();
    }

    throw err;
  }
}

/**
 * =========================================
 * ROOT
 * =========================================
 */
app.get("/", async (req, res) => {
  try {
    return res.json({
      status: "ok",
    });
  } catch (err) {
    console.error(err.response?.data || err.message);

    return res.status(500).json({
      success: false,
      error: err.response?.data || err.message,
    });
  }
});

/**
 * =========================================
 * STEP 1
 * CONNECT TO MYOB
 * =========================================
 */
app.get("/connect-myob", async (req, res) => {
  try {
    const authUrl =
      `https://secure.myob.com/oauth2/account/authorize` +
      `?client_id=${encodeURIComponent(MYOB_CLIENT_ID)}` +
      `&redirect_uri=${encodeURIComponent(MYOB_REDIRECT_URI)}` +
      `&response_type=code` +
      `&scope=${encodeURIComponent(MYOB_SCOPES)}` +
      `&prompt=consent`;

    console.log("AUTH URL:", authUrl);

    return res.redirect(authUrl);
  } catch (err) {
    console.error(err.response?.data || err.message);

    return res.status(500).json({
      success: false,
      error: err.response?.data || err.message,
    });
  }
});

/**
 * =========================================
 * STEP 2
 * CALLBACK FROM MYOB
 * =========================================
 */
app.get("/api/callback/myob", async (req, res) => {
  try {
    const { code, businessId } = req.query;

    console.log("CODE:", code);
    console.log("BUSINESS ID:", businessId);

    /**
     * EXCHANGE CODE FOR TOKENS
     */
    const tokenResponse = await axios.post(
      "https://secure.myob.com/oauth2/v1/authorize",
      new URLSearchParams({
        client_id: MYOB_CLIENT_ID,
        client_secret: MYOB_CLIENT_SECRET,
        scope: MYOB_SCOPES,
        code,
        redirect_uri: MYOB_REDIRECT_URI,
        grant_type: "authorization_code",
      }),
      {
        headers: {
          "Content-Type":
            "application/x-www-form-urlencoded",
        },
      }
    );

    /**
     * STORE FULL CONNECTION
     */
    MYOB_CONNECTION = {
      businessId,
      ...tokenResponse.data,
    };

    console.log(
      "MYOB CONNECTION:",
      MYOB_CONNECTION
    );

    return res.json({
      success: true,
      connection: MYOB_CONNECTION,
    });
  } catch (err) {
    console.error(err.response?.data || err.message);

    return res.status(500).json({
      success: false,
      error: err.response?.data || err.message,
    });
  }
});

/**
 * =========================================
 * MANUAL SET CONNECTION
 * =========================================
 *
 * Simulates loading JSONB from DB
 */
app.post("/set-connection", async (req, res) => {
  try {
    MYOB_CONNECTION = req.body;

    return res.json({
      success: true,
      message: "MYOB connection loaded",
      connection: MYOB_CONNECTION,
    });
  } catch (err) {
    console.error(err);

    return res.status(500).json({
      success: false,
      error: err.message,
    });
  }
});

/**
 * =========================================
 * GET CURRENT CONNECTION
 * =========================================
 */
app.get("/connection", async (req, res) => {
  try {
    return res.json({
      success: true,
      connection: MYOB_CONNECTION,
    });
  } catch (err) {
    console.error(err);

    return res.status(500).json({
      success: false,
      error: err.message,
    });
  }
});

/**
 * =========================================
 * MANUAL TOKEN REFRESH
 * =========================================
 */
app.get("/refresh-token", async (req, res) => {
  try {
    const response =
      await refreshAccessToken();

    return res.json({
      success: true,
      tokens: response,
      activeConnection: MYOB_CONNECTION,
    });
  } catch (err) {
    console.error(err.response?.data || err.message);

    return res.status(500).json({
      success: false,
      error: err.response?.data || err.message,
    });
  }
});

/**
 * =========================================
 * GET COMPANY INFO
 * =========================================
 */
app.get("/company", async (req, res) => {
  try {
    if (!MYOB_CONNECTION) {
      return res.status(400).json({
        success: false,
        message: "MYOB not connected",
      });
    }

    const response =
      await makeMyobRequest(async () => {
        return await axios.get(
          `${MYOB_API_URL}/${MYOB_CONNECTION.businessId}/Company/Preferences`,
          {
            headers: getHeaders(),
          }
        );
      });

    return res.json(response.data);
  } catch (err) {
    console.error(err.response?.data || err.message);

    return res.status(500).json({
      success: false,
      error: err.response?.data || err.message,
    });
  }
});

/**
 * =========================================
 * GET EMPLOYEES
 * =========================================
 */
app.get("/employees", async (req, res) => {
  try {
    if (!MYOB_CONNECTION) {
      return res.status(400).json({
        success: false,
        message: "MYOB not connected",
      });
    }

    const response =
      await makeMyobRequest(async () => {
        return await axios.get(
          `${MYOB_API_URL}/${MYOB_CONNECTION.businessId}/Contact/Employee`,
          {
            headers: getHeaders(),
          }
        );
      });

    return res.json(response.data);
  } catch (err) {
    console.error(err.response?.data || err.message);

    return res.status(500).json({
      success: false,
      error: err.response?.data || err.message,
    });
  }
});

/**
 * =========================================
 * GET PAYROLL CATEGORIES
 * =========================================
 */
app.get("/payroll-categories", async (req, res) => {
  try {
    if (!MYOB_CONNECTION) {
      return res.status(400).json({
        success: false,
        message: "MYOB not connected",
      });
    }

    const response =
      await makeMyobRequest(async () => {
        return await axios.get(
          `${MYOB_API_URL}/${MYOB_CONNECTION.businessId}/Payroll/PayrollCategory/Wage`,
          {
            headers: getHeaders(),
          }
        );
      });

    return res.json(response.data);
  } catch (err) {
    console.error(err.response?.data || err.message);

    return res.status(500).json({
      success: false,
      error: err.response?.data || err.message,
    });
  }
});

/**
 * =========================================
 * GET TIMESHEETS
 * =========================================
 */
app.get("/timesheets", async (req, res) => {
  try {
    if (!MYOB_CONNECTION) {
      return res.status(400).json({
        success: false,
        message: "MYOB not connected",
      });
    }

    const response =
      await makeMyobRequest(async () => {
        return await axios.get(
          `${MYOB_API_URL}/${MYOB_CONNECTION.businessId}/Payroll/Timesheet`,
          {
            headers: getHeaders(),
          }
        );
      });

    return res.json(response.data);
  } catch (err) {
    console.error(err.response?.data || err.message);

    return res.status(500).json({
      success: false,
      error: err.response?.data || err.message,
    });
  }
});

/**
 * =========================================
 * CREATE DUMMY PAY ITEMS
 * =========================================
 */
app.post(
  "/create-dummy-pay-items",
  async (req, res) => {
    try {
      if (!MYOB_CONNECTION) {
        return res.status(400).json({
          success: false,
          message: "MYOB not connected",
        });
      }

      const businessId =
        MYOB_CONNECTION.businessId;

      /**
       * PAY ITEM 1
       */
      const payItem1 = {
        Name: "NDIS Sleepover Allowance 36",

        WageType: "Hourly",

        StpCategory: "AllowanceOther",

        HourlyDetails: {
          PayRate: "FixedHourly",

          FixedHourlyRate: 25,

          AutomaticallyAdjustBaseAmounts:
            true,
        },
      };

      /**
       * PAY ITEM 2
       */
      const payItem2 = {
        Name: "NDIS Weekend Support 35",

        WageType: "Hourly",

        StpCategory: "GrossPayments",

        HourlyDetails: {
          PayRate: "FixedHourly",

          FixedHourlyRate: 45,

          AutomaticallyAdjustBaseAmounts:
            true,
        },
      };

      /**
       * ENDPOINT
       */
      const url =
        `https://api.myob.com/accountright/` +
        `${businessId}/Payroll/PayrollCategory/Wage`;

      /**
       * CREATE PAY ITEM 1
       */
      // const response1 =
      //   await makeMyobRequest(async () => {
      //     return await axios.post(
      //       url,
      //       payItem1,
      //       {
      //         headers: getHeaders(),
      //       }
      //     );
      //   });

      const createResponse1 =
  await makeMyobRequest(async () => {
    return await axios.post(
      url,
      payItem1,
      {
        headers: getHeaders(),
      }
    );
  });

/**
 * GET CREATED RESOURCE
 */
const createdItem1Location =
  createResponse1.headers.location;

const response1 =
  await makeMyobRequest(async () => {
    return await axios.get(
      createdItem1Location,
      {
        headers: getHeaders(),
      }
    );
  });

      /**
       * CREATE PAY ITEM 2
       */
      const createResponse2 =
        await makeMyobRequest(async () => {
          return await axios.post(
            url,
            payItem2,
            {
              headers: getHeaders(),
            }
          );
        });

      /**
       * GET CREATED RESOURCE 2
       */
      const createdItem2Location =
        createResponse2.headers.location;

      const response2 =
        await makeMyobRequest(async () => {
          return await axios.get(
            createdItem2Location,
            {
              headers: getHeaders(),
            }
          );
        });
        await makeMyobRequest(async () => {
          return await axios.post(
            url,
            payItem2,
            {
              headers: getHeaders(),
            }
          );
        });

      console.log(
        "PAY ITEMS CREATED:",
        response1,
        response2
      );

      return res.json({
        success: true,

        created: [
          response1.data,
          response2.data,
        ],

        activeConnection: {
          businessId:
            MYOB_CONNECTION.businessId,

          scope:
            MYOB_CONNECTION.scope,
        },
      });
    } catch (err) {
      console.error(
        err.response?.data || err.message
      );

      return res.status(500).json({
        success: false,
        error:
          err.response?.data || err.message,
      });
    }
  }
);

/**
 * =========================================
 * START SERVER
 * =========================================
 */
app.listen(PORT, () => {
  console.log(
    `Server running on port ${PORT}`
  );
});
