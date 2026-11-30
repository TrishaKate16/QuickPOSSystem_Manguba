export const productManagementPage = (req, res) => {
  return res.render("products", {
    title: "Products",
    username: req.session.username,
    inventoryStylesheet: true,
    productStylesheet: true,
  });
};
