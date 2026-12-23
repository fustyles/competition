// 執行結果：輸入以藍色（#1D4ED8）、輸出以紅色（#DC2626）顯示
Blockly.JavaScript['javascript_data_input'] = function(block) {	
	Blockly.JavaScript.definitions_['javascript_data_input'] = 'async function variable_input (msg, type) {\n'+
	'  var input;\n'+
	'  if (type=="NUMBER") {\n'+
	'    input = Number(prompt(msg));\n'+
	'  } else\n'+
	'  	input = prompt(msg);\n'+	
	'  document.body.insertAdjacentHTML("beforeend", "<span class=\\"io-in\\" style=\\"color:#1D4ED8;\\">"+(msg?(msg+"："):"'+Blockly.Msg["JAVASCRIPT_INPUT"]+'")+String(input).replace(/ /g,"&nbsp;")+"</span><br>");\n'+
	'  return input;\n'+
	'}';

	var type = block.getFieldValue('type');
	var TEXT = Blockly.JavaScript.valueToCode(block, 'TEXT', Blockly.JavaScript.ORDER_ATOMIC)|| "''";	
	var code = 'await variable_input('+TEXT+', "'+type+'")';
	return [code, Blockly.JavaScript.ORDER_ATOMIC];
};

Blockly.JavaScript['javascript_data_output'] = function(block) {
	Blockly.JavaScript.definitions_['javascript_data_output'] = 'async function data_output (msg, text) {\n'+
	'  document.body.insertAdjacentHTML("beforeend", "<span class=\\"io-out\\" style=\\"color:#DC2626;\\">"+(msg?(msg+"："):"'+Blockly.Msg["JAVASCRIPT_OUTPUT"]+'")+String(text).replace(/ /g,"&nbsp;")+"</span><br>");\n'+
	'}';	
	var TEXT = Blockly.JavaScript.valueToCode(block, 'TEXT', Blockly.JavaScript.ORDER_ATOMIC)|| "''";
	var code = 'await data_output("'+Blockly.Msg["JAVASCRIPT_DATA_OUTPUT"]+'",'+TEXT+');\n';	
	return code;
};
Blockly.JavaScript.forBlock['javascript_data_output_scratch'] = Blockly.JavaScript.forBlock['javascript_data_output'] || Blockly.JavaScript['javascript_data_output'];

Blockly.JavaScript['javascript_start_scratch'] = function(block) {
	const nextBlock = block.getNextBlock();
	if (nextBlock)
		var code = Blockly.JavaScript.blockToCode(nextBlock);
	else
		var code = "";
	
	return code;
};

Blockly.JavaScript['javascript_data_input_scratch'] = function(block) {		
	Blockly.JavaScript.definitions_['javascript_data_input_data'] = 'var input_data;';	
	Blockly.JavaScript.definitions_['javascript_data_input'] = 'async function variable_input (msg) {\n'+
	'  var input = prompt(msg);\n'+	
	'  document.body.insertAdjacentHTML("beforeend", "<span class=\\"io-in\\" style=\\"color:#1D4ED8;\\">"+(msg?(msg+"："):"'+Blockly.Msg["JAVASCRIPT_INPUT"]+'")+String(input).replace(/ /g,"&nbsp;")+"</span><br>");\n'+
    '  if (input.trim() !== "" && !isNaN(input) && input.replace(/[+\\-.]/g, "").length <= 15)\n'+
    '      input = Number(input);\n'+
	'  return input;\n'+
	'}';

	var TEXT = Blockly.JavaScript.valueToCode(block, 'TEXT', Blockly.JavaScript.ORDER_ATOMIC)|| "''";	
	var code = 'input_data = await variable_input('+TEXT+');\n';
	return code;
};

Blockly.JavaScript['javascript_data_input_get_scratch'] = function(block) {
	var code = 'input_data';
	return [code, Blockly.JavaScript.ORDER_ATOMIC];
};

Blockly.JavaScript['javascript_console_scratch'] = function(block) {	
	Blockly.JavaScript.definitions_['javascript_consoleOutput'] = 'function consoleOutput(text) {\n'+
	'  if (window.__consoleToBody) {\n'+
	'    document.body.insertAdjacentHTML("beforeend", "<span class=\\"console-msg\\" style=\\"color:#E67E00;\\">"+String(text).replace(/ /g,"&nbsp;")+"</span><br>");\n'+
	'    return;\n'+
	'  }\n'+
	'  var parentDoc = window.parent.document;\n'+
	'  var div = parentDoc.getElementById("console_output");\n'+
	'  if (!div) return;\n'+
	'  if (div.style.display!="none")\n'+
	'    div.innerHTML += (div.innerHTML?"<br>":"") + text;\n'+
	'}';
    
	var TEXT = Blockly.JavaScript.valueToCode(block, 'TEXT', Blockly.JavaScript.ORDER_ATOMIC)|| "''";	
	var code = 'consoleOutput('+TEXT+');\n';
	return code;
};

Blockly.JavaScript['controls_if_1_scratch'] = function(block) {
  var value_condition = Blockly.JavaScript.valueToCode(block, 'condition', Blockly.JavaScript.ORDER_ATOMIC);
  var statements_statement_if = Blockly.JavaScript.statementToCode(block, 'statement_if');
  var code = 'if ('+value_condition+') {\n'+statements_statement_if+'\n}\n';
  return code;
};

Blockly.JavaScript['controls_if_2_scratch'] = function(block) {
  var value_condition = Blockly.JavaScript.valueToCode(block, 'condition', Blockly.JavaScript.ORDER_ATOMIC);
  var statements_statement_if = Blockly.JavaScript.statementToCode(block, 'statement_if');
  var statements_statement_else = Blockly.JavaScript.statementToCode(block, 'statement_else');
  var code = 'if ('+value_condition+') {\n'+statements_statement_if+'\n}\nelse{\n'+statements_statement_else+'\n}\n';
  return code;
};

//Blockly.JavaScript['controls_repeat_ext_scratch'] = Blockly.JavaScript.forBlock['controls_repeat_ext'] || Blockly.JavaScript['controls_repeat_ext'];
Blockly.JavaScript['controls_repeat_ext_scratch'] = function(block) {
  var times = Blockly.JavaScript.valueToCode(block, 'TIMES', Blockly.JavaScript.ORDER_FUNCTION_CALL);
  var statements_do = Blockly.JavaScript.statementToCode(block, 'DO');
  var id = "times_"+block.id.replace(/[^a-zA-Z0-9 ]/g, '');
  var i = "i_"+block.id.replace(/[^a-zA-Z0-9 ]/g, '');
  return "var "+id+" = Number("+times+");\nfor (var "+i+" = 0; "+i+" < "+id+"; "+i+"++) {\n"+statements_do+"await delay(0.01);\n}\n";
};
Blockly.JavaScript.forBlock['controls_whileUntil_scratch'] = Blockly.JavaScript.forBlock['controls_whileUntil'] || Blockly.JavaScript['controls_whileUntil'];
Blockly.JavaScript.forBlock['controls_flow_statements_scratch'] = Blockly.JavaScript.forBlock['controls_flow_statements'] || Blockly.JavaScript['controls_flow_statements'];

Blockly.JavaScript['text_join_scratch'] = function(block) {
  var text1 = Blockly.JavaScript.valueToCode(block, 'VALUE1', Blockly.JavaScript.ORDER_FUNCTION_CALL) || "''";	
  var text2 = Blockly.JavaScript.valueToCode(block, 'VALUE2', Blockly.JavaScript.ORDER_FUNCTION_CALL) || "''";	

  var code;
  
  code = 'String('+text1+')+String('+text2+')';
  return [code, Blockly.JavaScript.ORDER_FUNCTION_CALL];
};

Blockly.JavaScript['text_charAt_scratch'] = function(block) {
  var text = Blockly.JavaScript.valueToCode(block, 'VALUE', Blockly.JavaScript.ORDER_FUNCTION_CALL) || "''";	
  var where = Blockly.JavaScript.valueToCode(block, 'WHERE', Blockly.JavaScript.ORDER_ATOMIC);

  var code;
  
  code = 'String('+text + ').charAt(Number('+where+')-1)';
  return [code, Blockly.JavaScript.ORDER_FUNCTION_CALL];
};

Blockly.JavaScript['text_contain_scratch'] = function(block) {
  var text = Blockly.JavaScript.valueToCode(block, 'VALUE', Blockly.JavaScript.ORDER_FUNCTION_CALL) || "''";	
  var find = Blockly.JavaScript.valueToCode(block, 'FIND', Blockly.JavaScript.ORDER_ATOMIC);

  var code;
  
  code = 'String('+text + ').includes(String('+find+'))';
  return [code, Blockly.JavaScript.ORDER_FUNCTION_CALL];
};

Blockly.JavaScript['text_length_scratch'] = function(block) {
  var text = Blockly.JavaScript.valueToCode(block, 'VALUE', Blockly.JavaScript.ORDER_FUNCTION_CALL) || "''";

  var code;
  
  code = 'String('+text + ').length';
  return [code, Blockly.JavaScript.ORDER_FUNCTION_CALL];
};

Blockly.JavaScript['variables_get_other'] = function(block) {
  var VAR = Blockly.JavaScript.nameDB_.getName(block.getFieldValue('VAR'), Blockly.VARIABLE_CATEGORY_NAME); 
  var code = VAR;
  return [code, Blockly.JavaScript.ORDER_FUNCTION_CALL];
};

Blockly.JavaScript.forBlock['variables_set_other'] = Blockly.JavaScript.forBlock['variables_set_local'] || Blockly.JavaScript['variables_set_local'];
Blockly.JavaScript.forBlock['math_change_other'] = Blockly.JavaScript.forBlock['math_change'] || Blockly.JavaScript['math_change'];

Blockly.JavaScript['variables_get_array'] = function(block) {
  var VAR = Blockly.JavaScript.nameDB_.getName(block.getFieldValue('VAR'), Blockly.VARIABLE_CATEGORY_NAME); 
  var code = VAR;
  return [code, Blockly.JavaScript.ORDER_FUNCTION_CALL];
};

Blockly.JavaScript['variables_get_boolean'] = function(block) {
  var VAR = Blockly.JavaScript.nameDB_.getName(block.getFieldValue('VAR'), Blockly.VARIABLE_CATEGORY_NAME); 
  var code = VAR;
  return [code, Blockly.JavaScript.ORDER_FUNCTION_CALL];
};

Blockly.JavaScript['list_addtolist_scratch'] = function(block) {
  var item = Blockly.JavaScript.valueToCode(block, 'ITEM', Blockly.JavaScript.ORDER_FUNCTION_CALL) || "''";	
  var VAR = Blockly.JavaScript.nameDB_.getName(block.getFieldValue('VAR'), Blockly.VARIABLE_CATEGORY_NAME); 
  var code = VAR+'.push('+item+');\n';
  return code;
};

Blockly.JavaScript['list_itemoflist_scratch'] = function(block) {
  var index = Blockly.JavaScript.valueToCode(block, 'INDEX', Blockly.JavaScript.ORDER_FUNCTION_CALL);	
  var VAR = Blockly.JavaScript.nameDB_.getName(block.getFieldValue('VAR'), Blockly.VARIABLE_CATEGORY_NAME); 
  var code = VAR+'['+index+'-1]';
  return [code, Blockly.JavaScript.ORDER_FUNCTION_CALL];
};

Blockly.JavaScript['list_deletealloflist_scratch'] = function(block) {
  var VAR = Blockly.JavaScript.nameDB_.getName(block.getFieldValue('VAR'), Blockly.VARIABLE_CATEGORY_NAME); 
  var code = VAR+' = [];\n';
  return code;
};

Blockly.JavaScript['list_lengthoflist_scratch'] = function(block) {
  var VAR = Blockly.JavaScript.nameDB_.getName(block.getFieldValue('VAR'), Blockly.VARIABLE_CATEGORY_NAME); 
  var code = VAR+'.length';
  return [code, Blockly.JavaScript.ORDER_FUNCTION_CALL];
};

Blockly.JavaScript['list_insertatlist_scratch'] = function(block) {
  var item = Blockly.JavaScript.valueToCode(block, 'ITEM', Blockly.JavaScript.ORDER_FUNCTION_CALL) || "''";		
  var VAR = Blockly.JavaScript.nameDB_.getName(block.getFieldValue('VAR'), Blockly.VARIABLE_CATEGORY_NAME); 
  var index = Blockly.JavaScript.valueToCode(block, 'INDEX', Blockly.JavaScript.ORDER_FUNCTION_CALL);  
  var code = VAR+'.splice('+index+'-1, 0, '+item+');\n';
  return code;
};

Blockly.JavaScript['list_replaceitemoflist_scratch'] = function(block) {
  var VAR = Blockly.JavaScript.nameDB_.getName(block.getFieldValue('VAR'), Blockly.VARIABLE_CATEGORY_NAME);
  var item = Blockly.JavaScript.valueToCode(block, 'ITEM', Blockly.JavaScript.ORDER_FUNCTION_CALL) || "''";	  
  var index = Blockly.JavaScript.valueToCode(block, 'INDEX', Blockly.JavaScript.ORDER_FUNCTION_CALL);  
  var code = VAR+'.splice('+index+'-1, 1, '+item+');\n';
  return code;
};

Blockly.JavaScript['list_deleteoflist_scratch'] = function(block) {
  var VAR = Blockly.JavaScript.nameDB_.getName(block.getFieldValue('VAR'), Blockly.VARIABLE_CATEGORY_NAME);
  var index = Blockly.JavaScript.valueToCode(block, 'INDEX', Blockly.JavaScript.ORDER_FUNCTION_CALL);  
  var code = VAR+'.splice('+index+'-1, 1);\n';
  return code;
};

Blockly.JavaScript['list_listcontainsitem_scratch'] = function(block) {
  var VAR = Blockly.JavaScript.nameDB_.getName(block.getFieldValue('VAR'), Blockly.VARIABLE_CATEGORY_NAME);
  var item = Blockly.JavaScript.valueToCode(block, 'ITEM', Blockly.JavaScript.ORDER_FUNCTION_CALL) || "''";	  
  var code = VAR+'.includes('+item+')';
  return [code, Blockly.JavaScript.ORDER_FUNCTION_CALL];
};

Blockly.JavaScript['list_itemnumoflist_scratch'] = function(block) {
  var VAR = Blockly.JavaScript.nameDB_.getName(block.getFieldValue('VAR'), Blockly.VARIABLE_CATEGORY_NAME);
  var item = Blockly.JavaScript.valueToCode(block, 'ITEM', Blockly.JavaScript.ORDER_FUNCTION_CALL) || "''";	  
  var code = VAR+'.indexOf('+item+')+1';
  return [code, Blockly.JavaScript.ORDER_FUNCTION_CALL];
};

//Blockly.JavaScript.forBlock['javascript_procedures_defnoreturn_scratch'] = Blockly.JavaScript.forBlock['procedures_defnoreturn'] || Blockly.JavaScript['procedures_defnoreturn'];

Blockly.JavaScript['javascript_procedures_defnoreturn_scratch'] = function(block, generator) {
    const functionName = Blockly.JavaScript.nameDB_.getName(block.getFieldValue('NAME'), "PROCEDURE");

    const varNames = [];
    const variables = block.getVars();
    for (let i = 0; i < variables.length; i++) {
        varNames.push(generator.nameDB_.getName(variables[i], "VARIABLE"));
    }
    const parameterString = varNames.join(', ');

	const nextBlock = block.getNextBlock();
	if (nextBlock)
		var statements = Blockly.JavaScript.blockToCode(nextBlock);
	else
		var statements = "";

    let functionCode = `function ${functionName}(${parameterString}) {\n${statements}}`;

    //if (functionCode.includes("await ")) {
        functionCode = `async ${functionCode}`;
    //}
    
    const finalCode = generator.scrub_(block, functionCode);

    generator.definitions_["%" + functionName] = finalCode;

    return null;
};

Blockly.JavaScript['javascript_procedures_callnoreturn_scratch'] = function(block) {
    const name = Blockly.JavaScript.nameDB_.getName(block.getFieldValue("NAME"), "PROCEDURE");
    const args = [];
    const vars = block.getVars();
    for (let i = 0; i < vars.length; i++) {
        args[i] = Blockly.JavaScript.valueToCode(
            block,
            "ARG" + i,
            Blockly.JavaScript.ORDER_NONE
        ) || "null";
    }
    const code = `await ${name}(${args.join(', ')});\n`;

    return code;
};

Blockly.JavaScript['javascript_variable_ns_scratch'] = function(block) {	
	var code = Blockly.JavaScript.nameDB_.getName(block.getFieldValue('variableName'), "VARIABLE");
	return ["arg_"+code, Blockly.JavaScript.ORDER_ATOMIC];
};

Blockly.JavaScript['javascript_variable_boolean_scratch'] = function(block) {	
	var code = Blockly.JavaScript.nameDB_.getName(block.getFieldValue('variableName'), "VARIABLE");
	return ["arg_"+code, Blockly.JavaScript.ORDER_ATOMIC];

};

Blockly.Blocks['variables_set'] = Blockly.Blocks['variables_set_local'];
Blockly.JavaScript.forBlock['variables_set'] = Blockly.JavaScript.forBlock['variables_set_local'] || Blockly.JavaScript['variables_set_local'];

Blockly.JavaScript.forBlock['text_print'] = Blockly.JavaScript.forBlock['javascript_console_scratch'] || Blockly.JavaScript['javascript_console_scratch'];
Blockly.JavaScript.forBlock['text_prompt_ext'] = Blockly.JavaScript.forBlock['javascript_data_input'] || Blockly.JavaScript['javascript_data_input'];

Blockly.JavaScript.forBlock['variables_set'] = Blockly.JavaScript.forBlock['variables_set_local'] || Blockly.JavaScript['variables_set_local'];
Blockly.JavaScript.forBlock['text_prompt'] = Blockly.JavaScript.forBlock['javascript_data_input'] || Blockly.JavaScript['javascript_data_input'];
