# Clean design (after your sample, 2026-12-18)

The look changed. Nothing else did: no data, workflow, security rule or calculation was touched.

- **Colours:** a white page, soft grey rounded panels, and one bright blue (#0071E3) for buttons, the selected menu item and charts. This blue is a little deeper than the sample's, so white text on it is easy to read (it meets the accessibility contrast standard).
- **Font:** Poppins, as in the sample. It is stored with the app itself (free licence), so no outside font service is used.
- **Menu:** a rounded grey panel with a soft blue glow. The selected page shows as a blue pill.
- **Top bar:** your organisation picker as a pill, your role, a round blue **+** button to add a record, and "Hello! <your name>".
- **Pages:** large bold titles, rounded panels without borders, tables on white, and pill-shaped buttons. Dashboard figures are large numbers.
- **Charts:** shades of blue. Forecasts on the Targets chart stay in a different colour, so they are never mistaken for measured data.
- **Sign-in page:** a blue panel on the left and a soft grey sign-in card. The preview account list no longer mentions the old sample company.
- **Small fix:** quantities no longer show computer rounding noise (for example, 101.19999999999999 km now shows as 101.2 km). Stored values are unchanged.

Tests: browser 83/83, unit 56, secrets 7.
The secrets check was narrowed slightly: the sign-in library contains the bare text "sb_secret_", which is a check for key formats and not a key. The test now looks for real keys only.
