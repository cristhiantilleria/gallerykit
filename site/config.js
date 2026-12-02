// Sales-site settings. Paste the Stripe payment link URLs here (https://buy.stripe.com/...).
// While a link is empty, its Buy button sends visitors to the price section or opens an email.
window.GALLERYKIT_SITE = {
  paymentLinks: {
    site: "",
    agency: "",
    // The $299 founding link for the first five agencies. Leave empty to use `agency`.
    agencyFounding: "",
  },
  // Set to false once the five founding licenses are sold: the page then shows $499.
  founding: true,
  // Optional: override the prices shown, e.g. { site: "$149", agency: "$499", agencyFounding: "$299" }.
  prices: null,
};
