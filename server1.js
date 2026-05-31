require("dotenv").config();

const express = require("express");
const axios = require("axios");

const app = express();

app.use(express.json());

console.log("🔥 LOADED SERVER1 FILE");

/**
 * ENV
 */
const PORT = process.env.PORT || 3000;

const MYOB_CLIENT_ID = process.env.MYOB_CLIENT_ID;
const MYOB_ACCESS_TOKEN = process.env.MYOB_ACCESS_TOKEN;
const MYOB_BUSINESS_ID = process.env.MYOB_BUSINESS_ID;
const MYOB_CFTOKEN = process.env.MYOB_CFTOKEN;

/**
 * DEBUG
 */
console.log("════════════════════════════════════");
console.log("MYOB CONFIG");
console.log("PORT:", PORT);

console.log(
  "CLIENT ID:",
  MYOB_CLIENT_ID || "MISSING"
);

console.log(
  "ACCESS TOKEN:",
  MYOB_ACCESS_TOKEN
    ? MYOB_ACCESS_TOKEN.slice(0, 25) + "..."
    : "MISSING"
);

console.log(
  "BUSINESS ID:",
  MYOB_BUSINESS_ID || "MISSING"
);

console.log(
  "CF TOKEN:",
  MYOB_CFTOKEN ? "EXISTS" : "NOT PROVIDED"
);

console.log("════════════════════════════════════");

/**
 * VALIDATE ENV
 */
if (!MYOB_CLIENT_ID) {
  console.error("❌ MYOB_CLIENT_ID missing");
}

if (!MYOB_ACCESS_TOKEN) {
  console.error("❌ MYOB_ACCESS_TOKEN missing");
}

if (!MYOB_BUSINESS_ID) {
  console.error("❌ MYOB_BUSINESS_ID missing");
}

/**
 * COMMON HEADERS
 */
function getHeaders() {
  const headers = {
    Authorization: `Bearer ${MYOB_ACCESS_TOKEN}`,
    "x-myobapi-key": MYOB_CLIENT_ID,
    "x-myobapi-version": "v2",
    Accept: "application/json",
    "Content-Type": "application/json",
    "Accept-Encoding": "gzip,deflate",
  };

  /**
   * OPTIONAL
   */
  if (MYOB_CFTOKEN) {
    headers["x-myobapi-cftoken"] = MYOB_CFTOKEN;
  }

  return headers;
}

/**
 * ROOT
 */
app.get("/", (req, res) => {
  return res.json({
    success: true,
    message: "MYOB tester running",
    businessId: MYOB_BUSINESS_ID,
  });
});

/**
 * TEST COMPANY
 */
app.get("/test-company", async (req, res) => {
  try {
    console.log("════════ TEST COMPANY ════════");

    const response = await axios.get(
      `https://api.myob.com/accountright/${MYOB_BUSINESS_ID}/Company/Preferences`,
      {
        headers: getHeaders(),
      }
    );

    return res.json({
      success: true,
      data: response.data,
    });
  } catch (err) {
    console.error("❌ TEST COMPANY FAILED");

    console.error(
      JSON.stringify(err.response?.data, null, 2)
    );

    return res.status(500).json({
      success: false,
      status: err.response?.status,
      error: err.response?.data || err.message,
    });
  }
});

/**
 * TEST EMPLOYEES
 */
app.get("/test-employees", async (req, res) => {
  try {
    console.log("════════ TEST EMPLOYEES ════════");

    const response = await axios.get(
      `https://api.myob.com/accountright/${MYOB_BUSINESS_ID}/Contact/Employee`,
      {
        headers: getHeaders(),
      }
    );

    return res.json({
      success: true,
      data: response.data,
    });
  } catch (err) {
    console.error("❌ TEST EMPLOYEES FAILED");

    console.error(
      JSON.stringify(err.response?.data, null, 2)
    );

    return res.status(500).json({
      success: false,
      status: err.response?.status,
      error: err.response?.data || err.message,
    });
  }
});

/**
 * TEST PAYROLL CATEGORY
 */
app.get("/test-payroll-get", async (req, res) => {
  try {
    console.log("════════ TEST PAYROLL GET ════════");

    const response = await axios.get(
      `https://api.myob.com/accountright/${MYOB_BUSINESS_ID}/Payroll/PayrollCategory/Wage`,
      {
        headers: getHeaders(),
      }
    );

    return res.json({
      success: true,
      data: response.data,
    });
  } catch (err) {
    console.error("❌ TEST PAYROLL FAILED");

    console.error(
      JSON.stringify(err.response?.data, null, 2)
    );

    return res.status(500).json({
      success: false,
      status: err.response?.status,
      error: err.response?.data || err.message,
    });
  }
});

/**
 * TEST CONTACT UPDATE
 *
 * THIS TESTS:
 * NON-PAYROLL WRITE ACCESS
 */
app.put("/test-contact-update", async (req, res) => {
  try {
    console.log(
      "════════ TEST CONTACT UPDATE ════════"
    );

    const employeeUID =
      "781f4891-f6b3-4179-aa20-af383df585c5";

    /**
     * FIRST GET EXISTING EMPLOYEE
     * IMPORTANT:
     * MYOB PUTS USUALLY REQUIRE
     * FULL OBJECT + ROWVERSION
     */
    const existingEmployee = await axios.get(
      `https://api.myob.com/accountright/${MYOB_BUSINESS_ID}/Contact/Employee/${employeeUID}`,
      {
        headers: getHeaders(),
      }
    );

    console.log("✅ EXISTING EMPLOYEE FETCHED");

    const employeeData = existingEmployee.data;

    /**
     * MODIFY SOMETHING SMALL
     */
    employeeData.FirstName = "Test";
    employeeData.LastName = "Updated";

    console.log("UPDATE BODY:");
    console.log(
      JSON.stringify(employeeData, null, 2)
    );

    /**
     * UPDATE EMPLOYEE
     */
    const response = await axios.put(
      `https://api.myob.com/accountright/${MYOB_BUSINESS_ID}/Contact/Employee/${employeeUID}`,
      employeeData,
      {
        headers: getHeaders(),
      }
    );

    console.log("✅ CONTACT UPDATE SUCCESS");

    return res.json({
      success: true,
      status: response.status,
      data: response.data,
    });
  } catch (err) {
    console.error(
      "❌ CONTACT UPDATE FAILED"
    );

    console.error(
      "STATUS:",
      err.response?.status
    );

    console.error(
      JSON.stringify(
        err.response?.data,
        null,
        2
      )
    );

    return res.status(500).json({
      success: false,
      status: err.response?.status,
      error: err.response?.data || err.message,
    });
  }
});

/**
 * TEST PAYSLIP POST
 */
app.post("/test-payslip", async (req, res) => {
  try {
    const employeeUID =
      "781f4891-f6b3-4179-aa20-af383df585c5";

    const payrollCategoryUID =
      "944fef3e-8ecd-46a8-88f3-c45062ad5a35";

    const now = new Date();

    const myobDate = `/Date(${now.getTime()})/`;

    const body = {
      Employee: {
        UID: employeeUID,
      },

      PaymentDate: myobDate,
      StartDate: myobDate,
      EndDate: myobDate,

      PayLines: [
        {
          PayrollCategory: {
            UID: payrollCategoryUID,
          },

          Hours: 1,
        },
      ],
    };

    console.log("════════ POST PAYSLIP ════════");

    console.log(
      JSON.stringify(body, null, 2)
    );

    const response = await axios.post(
      `https://api.myob.com/accountright/${MYOB_BUSINESS_ID}/Payroll/Payslip`,
      body,
      {
        headers: getHeaders(),
      }
    );

    console.log("✅ PAYSLIP SUCCESS");

    return res.json({
      success: true,
      status: response.status,
      data: response.data,
    });
  } catch (err) {
    console.error("❌ PAYSLIP FAILED");

    console.error(
      JSON.stringify(err.response?.data, null, 2)
    );

    return res.status(500).json({
      success: false,
      status: err.response?.status,
      error: err.response?.data || err.message,
    });
  }
});

/**
 * START
 */
app.listen(PORT, () => {
  console.log(`🚀 Server running on port ${PORT}`);
});