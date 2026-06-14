# Import Ingestion Report - expenses_export.csv

This report lists every row processed from `expenses_export.csv`, the anomaly detected, the resolution action taken, and the final status of the transaction in the database.

---

## Ingestion Summary

*   **Total Raw CSV Rows:** 42 (excluding header)
*   **Total Transactions Created:** 39
    *   **Expenses Imported:** 37
    *   **Settlements Recorded:** 2
*   **Total Rows Skipped/Merged:** 3
*   **Total Anomalies Resolved:** 33
*   **Conservation of Balance Check:** **0.00 INR (PASSED)**

---

## Ingestion Log (Row-by-Row)

| Row | Transaction Description | Original Amount | Final Status | Resolution Action / Details |
| :--- | :--- | :--- | :--- | :--- |
| **2** | February rent | 48000 INR | **IMPORTED (EXPENSE)** | Imported as equal split. |
| **3** | Groceries BigBasket | 2340 INR | **IMPORTED (EXPENSE)** | Imported as equal split. |
| **4** | Wifi bill Feb | 1199 INR | **IMPORTED (EXPENSE)** | Imported as equal split. |
| **5** | Dinner at Marina Bites | 3200 INR | **IMPORTED (EXPENSE)** | Imported as equal split. |
| **6** | dinner - marina bites | 3200 INR | **SKIPPED (DUPLICATE)** | Skipped duplicate Marina Bites entry (Row 5 won). |
| **7** | Electricity Feb | "1,200" INR | **IMPORTED (EXPENSE)** | Cleaned formatting characters, imported as ₹1,200.00. |
| **8** | Maid salary Feb | 3000 INR | **IMPORTED (EXPENSE)** | Imported as equal split. |
| **9** | Movie night snacks | 640 INR | **IMPORTED (EXPENSE)** | Corrected payer casing (`priya` -> `Priya`). |
| **10** | Cylinder refill | 899.995 INR | **IMPORTED (EXPENSE)** | Rounded sub-penny precision to ₹900.00. |
| **11** | Groceries DMart | 1875 INR | **IMPORTED (EXPENSE)** | Corrected typo in payer name (`Priya S` -> `Priya`). |
| **12** | Aisha birthday cake | 1500 INR | **IMPORTED (EXPENSE)** | Imported as unequal split. Aisha excluded. |
| **13** | House cleaning supplies | 780 INR | **IMPORTED (EXPENSE)** | Resolved missing payer; mapped payment to `Aisha`. |
| **14** | Rohan paid Aisha back | 5000 INR | **IMPORTED (SETTLEMENT)** | Reclassified settlement expense to repayment from Rohan to Aisha. |
| **15** | Pizza Friday | 1440 INR | **IMPORTED (EXPENSE)** | Pro-rated percentages to sum to 100% (Aisha 27.27%, Rohan 27.27%, Priya 27.27%, Meera 18.18%). |
| **16** | March rent | 48000 INR | **IMPORTED (EXPENSE)** | Parsed date format `01/03/2026` as `2026-03-01`. |
| **17** | Groceries BigBasket | 2810 INR | **IMPORTED (EXPENSE)** | Imported as equal split. |
| **18** | Wifi bill Mar | 1199 INR | **IMPORTED (EXPENSE)** | Imported as equal split. |
| **19** | Goa flights | 32400 INR | **IMPORTED (EXPENSE)** | Imported as equal split with guest Dev. |
| **20** | Goa villa booking | 540 USD | **IMPORTED (EXPENSE)** | Converted USD to INR at rate of 83 (Total: ₹44,820.00). |
| **21** | Beach shack lunch | 84 USD | **IMPORTED (EXPENSE)** | Converted USD to INR at rate of 83 (Total: ₹6,972.00). |
| **22** | Scooter rentals | 3600 INR | **IMPORTED (EXPENSE)** | Imported as share split. |
| **23** | Parasailing | 150 USD | **IMPORTED (EXPENSE)** | Converted USD to INR (₹12,450.00). Excluded non-member `Dev's friend Kabir` (share absorbed by Dev). |
| **24** | Dinner at Thalassa | 2400 INR | **SKIPPED (CONFLICT)** | Skipped duplicate Thalassa dinner (Row 25 won). |
| **25** | Thalassa dinner | 2450 INR | **IMPORTED (EXPENSE)** | Imported Thalassa dinner row. |
| **26** | Parasailing refund | -30 USD | **IMPORTED (REFUND)** | Converted to -₹2,490.00 INR. Refunded all members proportionally. |
| **27** | Airport cab | 1100 INR | **IMPORTED (EXPENSE)** | Trimmed whitespace in payer name (`rohan ` -> `Rohan`). Inferred year 2026 for date (`2026-03-14`). |
| **28** | Groceries DMart | 2105 (no currency) | **IMPORTED (EXPENSE)** | Defaulted missing currency to `INR`. |
| **29** | Electricity Mar | 1450 INR | **IMPORTED (EXPENSE)** | Cleaned leading whitespace in amount string. |
| **30** | Maid salary Mar | 3000 INR | **IMPORTED (EXPENSE)** | Imported as equal split. |
| **31** | Dinner order Swiggy | 0 INR | **SKIPPED (ZERO AMOUNT)** | Skipped zero amount Swiggy expense. |
| **32** | Weekend brunch | 2200 INR | **IMPORTED (EXPENSE)** | Pro-rated percentages to 100% (Aisha 27.27%, Rohan 27.27%, Priya 27.27%, Meera 18.18%). |
| **33** | Meera farewell dinner | 4800 INR | **IMPORTED (EXPENSE)** | Imported as equal split. |
| **34** | Deep cleaning service | 2500 INR | **IMPORTED (EXPENSE)** | Resolved date ambiguity `04/05/2026` as April 5, 2026 (`2026-04-05`). |
| **35** | April rent | 48000 INR | **IMPORTED (EXPENSE)** | Imported as share split (Aisha 2, Rohan 1, Priya 1). |
| **36** | Groceries BigBasket | 2640 INR | **IMPORTED (EXPENSE)** | Excluded inactive member `Meera` (moved out March 31). Split among Aisha, Rohan, and Priya. |
| **37** | Wifi bill Apr | 1199 INR | **IMPORTED (EXPENSE)** | Imported as equal split. |
| **38** | Sam deposit share | 15000 INR | **IMPORTED (SETTLEMENT)** | Reclassified settlement expense to repayment from Sam to Aisha. |
| **39** | Housewarming drinks | 3100 INR | **IMPORTED (EXPENSE)** | Imported as equal split (including new member Sam). |
| **40** | Electricity Apr | 1380 INR | **IMPORTED (EXPENSE)** | Imported as equal split. |
| **41** | Groceries DMart | 1990 INR | **IMPORTED (EXPENSE)** | Imported as equal split. |
| **42** | Furniture for common room | 12000 INR | **IMPORTED (EXPENSE)** | Stored as equal split (ignored redundant share details). |
| **43** | Maid salary Apr | 3000 INR | **IMPORTED (EXPENSE)** | Imported as equal split. |
