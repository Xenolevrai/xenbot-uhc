const { model, Schema } = require('mongoose');

let MessageDemandeBlackList = new Schema({
    ServerSend: String, 
    ServerReceive: String
});

module.exports = model('MessageDemandeBlackList', MessageDemandeBlackList);