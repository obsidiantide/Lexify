import { h, hydrate } from "preact";
import { Home } from "./home.js";
import template from "template";

hydrate(h(Home, { template }), document.getElementById("root"));
